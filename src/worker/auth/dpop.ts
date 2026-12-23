// DPoP proofs (RFC 9449), required by AT Protocol OAuth.
import { base64url, base64urlText, randomToken } from './util.ts';

export async function generateDpopKey(): Promise<JsonWebKey> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])) as CryptoKeyPair;
  return (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
}

async function dpopProof(jwk: JsonWebKey, url: string, nonce?: string): Promise<string> {
  const header = { typ: 'dpop+jwt', alg: 'ES256', jwk: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y } };
  const payload = { jti: randomToken(16), htm: 'POST', htu: url, iat: Math.floor(Date.now() / 1000), nonce };
  const input = `${base64urlText(JSON.stringify(header))}.${base64urlText(JSON.stringify(payload))}`;
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(input));
  return `${input}.${base64url(new Uint8Array(signature))}`;
}

/** Form POST with a DPoP proof, retrying once with the nonce the server asks for. */
export async function dpopPost(jwk: JsonWebKey, url: string, params: URLSearchParams): Promise<Response> {
  const send = async (nonce?: string) =>
    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        DPoP: await dpopProof(jwk, url, nonce),
      },
      body: params.toString(),
    });
  const first = await send();
  const nonce = first.headers.get('DPoP-Nonce');
  return !first.ok && nonce ? send(nonce) : first;
}
