// Web Push : chiffrement RFC 8291 (aes128gcm) et signature VAPID RFC 8292, avec WebCrypto seulement.
const enc = new TextEncoder();
type Bytes = Uint8Array<ArrayBuffer>;
export const b64 = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = (s: string): Bytes => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const concat = (...a: Uint8Array[]): Bytes => {
  const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let i = 0; for (const x of a) { out.set(x, i); i += x.length; }
  return out;
};
async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, bytes: number): Promise<Bytes> {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, bytes * 8));
}

export interface Subscription { endpoint: string; p256dh: string; auth: string }

export async function newVapidKeys() {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { publicKey: b64(await crypto.subtle.exportKey('raw', k.publicKey)), privateJwk: await crypto.subtle.exportKey('jwk', k.privateKey) };
}

export async function encrypt(sub: Subscription, text: string): Promise<Bytes> {
  const ecdh = { name: 'ECDH', namedCurve: 'P-256' };
  const theirs = unb64(sub.p256dh);
  const mine = await crypto.subtle.generateKey(ecdh, true, ['deriveBits']);
  const minePub = new Uint8Array(await crypto.subtle.exportKey('raw', mine.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, ecdh, false, []) }, mine.privateKey, 256));
  const ikm = await hkdf(unb64(sub.auth), shared, concat(enc.encode('WebPush: info\0'), theirs, minePub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(enc.encode(text), Uint8Array.of(2))));
  return concat(salt, Uint8Array.of(0, 0, 16, 0, minePub.length), minePub, body); // enregistrements de 4096 octets
}

export async function vapidHeader(endpoint: string, publicKey: string, privateJwk: JsonWebKey, subject: string) {
  const part = (o: unknown) => b64(enc.encode(JSON.stringify(o)));
  const data = part({ typ: 'JWT', alg: 'ES256' }) + '.'
    + part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject });
  const key = await crypto.subtle.importKey('jwk', privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(data));
  return `vapid t=${data}.${b64(sig)}, k=${publicKey}`;
}

/** Sans texte, l'envoi réveille seulement l'appareil ; `topic` ne garde que le dernier s'il est éteint. */
export async function send(sub: Pick<Subscription, 'endpoint'> & Partial<Subscription>, text: string | null, vapid: { publicKey: string; privateJwk: JsonWebKey; subject: string }, topic?: string) {
  return fetch(sub.endpoint, {
    method: 'POST', body: text === null ? new Uint8Array(0) : await encrypt(sub as Subscription, text),
    headers: {
      Authorization: await vapidHeader(sub.endpoint, vapid.publicKey, vapid.privateJwk, vapid.subject),
      ...(text === null ? {} : { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' }),
      ...(topic ? { Topic: topic } : {}), TTL: '86400', Urgency: 'high',
    },
  });
}
