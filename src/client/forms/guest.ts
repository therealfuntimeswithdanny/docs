// Answering a form without signing in, when its owner allows it. The server
// reads the form, and saves the answers with an account of its own (see
// src/worker/anonymousForm.ts).

import { anonymousPath, ANONYMOUS_PATH, type AnonymousAnswer, type AnonymousError, type AnonymousForm, type AnonymousStatus } from '../../shared/anonymousForm.ts';
import { blobCid, blobMime } from './blobRef.ts';
import { FormNotFoundError } from './spaces.ts';
import { fileAddress } from '../svg.ts';

const soon = () => AbortSignal.timeout(30_000);

// `code` is why, or nothing if the server couldn't be reached.
export class GuestError extends Error {
  readonly code?: AnonymousError;
  constructor(code?: AnonymousError) { super(code ?? 'Unreachable'); this.code = code; }
}

async function ask(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, { cache: 'no-store', signal: soon(), ...init }).catch(() => { throw new GuestError(); });
  if (response.ok) return response;
  const { error } = await response.json().catch(() => ({})) as { error?: AnonymousError };
  if (error === 'NotFound') throw new FormNotFoundError('This form doesn\'t exist, or its owner deleted it.');
  throw new GuestError(error);
}

// Whether this server takes such answers, and the account it saves them on.
// Unknown when it can't be reached.
let status: Promise<AnonymousStatus | undefined> | undefined;
export const anonymousStatus = (): Promise<AnonymousStatus | undefined> => {
  status ??= ask(ANONYMOUS_PATH).then((response) => response.json() as Promise<AnonymousStatus>).catch(() => { status = undefined; return undefined; });
  return status;
};

export class GuestForm {
  private path: string;
  private siteKey = '';
  private images = new Map<string, Promise<string | undefined>>();
  private last: { body: string; key: string } | undefined;
  constructor(did: string, rkey: string) { this.path = anonymousPath(did, rkey); }

  async getQuestions(): Promise<Record<string, unknown>> {
    const { form, siteKey } = await (await ask(this.path)).json() as AnonymousForm;
    this.siteKey = siteKey;
    return form;
  }

  imageUrl(blob: unknown): Promise<string | undefined> {
    const cid = blobCid(blob);
    if (!cid) return Promise.resolve(undefined);
    let url = this.images.get(cid);
    if (!url) {
      url = ask(`${this.path}/image/${cid}`).then(async (response) => fileAddress(new Uint8Array(await response.arrayBuffer()), blobMime(blob)));
      url.catch(() => this.images.delete(cid));
      this.images.set(cid, url);
    }
    return url;
  }

  // `holder` is where Turnstile asks something, in the rare case it has to.
  async send(answer: Omit<AnonymousAnswer, 'key' | 'token'>, holder: HTMLElement): Promise<void> {
    const token = await humanToken(this.siteKey, holder);
    // The same answers sent again, after an error, are the same response.
    const body = JSON.stringify(answer);
    if (this.last?.body !== body) this.last = { body, key: crypto.randomUUID().replaceAll('-', '') };
    await ask(this.path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...answer, key: this.last.key, token } satisfies AnonymousAnswer),
    });
    this.last = undefined;
  }
}

// --- Turnstile ---
// Cloudflare's check for scripts that fill in forms. Only loaded for people who
// aren't signed in, once they start answering.
type Turnstile = {
  render: (holder: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
};
const loaded = () => (window as unknown as { turnstile?: Turnstile }).turnstile;

let loading: Promise<Turnstile> | undefined;
export function loadTurnstile(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    const failed = () => { loading = undefined; script.remove(); reject(new GuestError('CheckFailed')); };
    script.onload = () => { const turnstile = loaded(); if (turnstile) resolve(turnstile); else failed(); };
    script.onerror = failed;
    document.head.append(script);
  });
  return loading;
}

// A new one each time: the server can check each only once.
async function humanToken(sitekey: string, holder: HTMLElement): Promise<string> {
  const turnstile = await loadTurnstile();
  let id: string | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      const failed = () => reject(new GuestError('CheckFailed'));
      id = turnstile.render(holder, {
        sitekey, action: 'form-answer', appearance: 'interaction-only', theme: 'auto', callback: resolve,
        'error-callback': () => { failed(); return true; }, 'timeout-callback': failed, 'unsupported-callback': failed,
      });
    });
  } finally {
    if (id) turnstile.remove(id);
  }
}
