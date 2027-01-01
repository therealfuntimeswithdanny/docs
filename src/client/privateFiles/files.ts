import { type BlobRef, isBlob, type Picked } from '../images/files.ts';

// A private file's record (cc.coffeencode.drive.privateFile) and the ways one
// can be encrypted. The encryption itself is in seal.ts, which is only loaded
// when it's needed. No page involved.

export const METHODS = {
  'aes-256-gcm': { name: 'AES-256-GCM', nonce: 12 },
  'xchacha20-poly1305': { name: 'XChaCha20-Poly1305', nonce: 24 },
} as const;
export type Method = keyof typeof METHODS;
export const DEFAULT_METHOD: Method = 'aes-256-gcm';
// Both end with a tag of this many bytes.
const TAG = 16;
// Bytes that encrypting adds to each part.
export const addedBy = (method: Method) => METHODS[method].nonce + TAG;

export const MIN_PASSWORD = 8;
// The costs of working out a key from a password that are taken from a record:
// any lower is too weak to have been made here, and any higher needs over 1 GB.
const MIN_COST = 15, MAX_COST = 20;

export type PrivateFile = { name: string; size: number; method: Method; salt: string; cost: number; key: string; parts: BlobRef[] };

export const UNTITLED_FILE = 'Untitled file';
export const fileName = (value: Record<string, unknown>) => (typeof value.name === 'string' && value.name.trim() ? value.name.trim() : UNTITLED_FILE);

export function privateFileFrom(value: Record<string, unknown>): PrivateFile | undefined {
  const { size, method, salt, cost, key, parts } = value;
  if (typeof method !== 'string' || !Object.hasOwn(METHODS, method) || typeof salt !== 'string' || typeof key !== 'string') return undefined;
  if (!Number.isInteger(cost) || (cost as number) < MIN_COST || (cost as number) > MAX_COST) return undefined;
  if (!Array.isArray(parts) || !parts.length || !parts.every(isBlob)) return undefined;
  return { name: fileName(value), size: typeof size === 'number' ? size : 0, method: method as Method, salt, cost: cost as number, key, parts };
}

// Any file will do, even a hidden one (a .env, say), except what a computer
// leaves in folders for itself.
const isLitter = ({ file }: Picked) => /^(\.ds_store|thumbs\.db|desktop\.ini|\._.*)$/i.test(file.name);
export const withoutLitter = (picked: Picked[]) => picked.filter((one) => !isLitter(one));
