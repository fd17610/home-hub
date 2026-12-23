import { createECDH, randomBytes } from 'node:crypto';
import * as ece from 'http_ece';
import { expect, it } from 'vitest';
import { b64, encrypt, newVapidKeys, unb64, vapidHeader } from '../supabase/functions/notifier/webpush';

it('le téléphone déchiffre la notification', async () => {
  const phone = createECDH('prime256v1'); phone.generateKeys();
  const auth = randomBytes(16), text = JSON.stringify({ title: 'Chloé', body: 'Du pain à 1,20 € ?' });
  const body = await encrypt({ endpoint: '', p256dh: b64(new Uint8Array(phone.getPublicKey())), auth: b64(new Uint8Array(auth)) }, text);
  expect(ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: phone, authSecret: auth }).toString()).toBe(text);
});

it('la signature du serveur est valide', async () => {
  const k = await newVapidKeys();
  const h = await vapidHeader('https://fcm.googleapis.com/fcm/send/x', k.publicKey, k.privateJwk, 'https://exemple.fr');
  const [, head, claims, sig, pub] = h.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/)!;
  const key = await crypto.subtle.importKey('raw', unb64(pub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, unb64(sig), new TextEncoder().encode(`${head}.${claims}`))).toBe(true);
  expect(JSON.parse(atob(claims))).toMatchObject({ aud: 'https://fcm.googleapis.com' });
});
