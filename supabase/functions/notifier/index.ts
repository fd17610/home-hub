// Envoie les notifications. Appelée uniquement par la base (déclencheurs), qui présente un secret partagé.
import { newVapidKeys, send, type Subscription } from './webpush.ts';

declare const Deno: { env: { get(k: string): string | undefined }; serve(f: (r: Request) => Promise<Response>): void };

const base = Deno.env.get('SUPABASE_URL') + '/rest/v1/';
const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
const key = keys.default ?? Object.values(keys)[0] ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const rest = async (path: string, method = 'GET', body?: unknown) => {
  const r = await fetch(base + path, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      apikey: key, 'Content-Type': 'application/json', Prefer: 'return=representation',
      ...(key.startsWith('sb_') ? {} : { Authorization: `Bearer ${key}` }),
    },
  });
  if (!r.ok) throw new Error(`${method} ${path.split('?')[0]} : ${r.status} ${await r.text()}`);
  return r.json();
};

interface Config { hook_secret: string; public_key: string | null; private_jwk: JsonWebKey | null }
interface Payload { setup?: boolean; /** le fil a changé, sans rien à annoncer */ silent?: boolean; household: string; except?: string | null; only?: string; title: string; body: string; tag?: string }

Deno.serve(async req => {
  const [c] = await rest('push_config?select=hook_secret,public_key,private_jwk') as Config[];
  if (!c || req.headers.get('x-hook-secret') !== c.hook_secret) return new Response('Accès refusé', { status: 401 });
  const p = await req.json() as Payload;

  // Première mise en service : la paire de clés est créée ici et ne sort jamais de la base.
  if (p.setup) {
    if (!c.public_key) {
      const k = await newVapidKeys();
      await rest('push_config?public_key=is.null', 'PATCH', { public_key: k.publicKey, private_jwk: k.privateJwk });
    }
    return Response.json({ ok: true });
  }
  if (!c.public_key || !c.private_jwk) return new Response('Clés absentes', { status: 409 });

  const id = encodeURIComponent;
  const who = p.only ? `&user_id=eq.${id(p.only)}` : p.except ? `&user_id=neq.${id(p.except)}` : '';
  const subs = p.silent ? [] : await rest(`push_subscriptions?select=endpoint,p256dh,auth&household_id=eq.${id(p.household)}${who}`) as Subscription[];
  // Tous les widgets du foyer, y compris celui de la personne qui vient d'écrire.
  const widgets = p.only ? [] : await rest(`widget_push?select=endpoint&household_id=eq.${id(p.household)}`) as { endpoint: string }[];
  const vapid = { publicKey: c.public_key, privateJwk: c.private_jwk, subject: 'https://fd17610.github.io/home-hub/' };
  const text = JSON.stringify({ title: p.title, body: p.body, tag: p.tag });
  const push = async (table: string, s: { endpoint: string }, body: string | null, topic?: string) => {
    try {
      const r = await send(s, body, vapid, topic);
      // Abonnement expiré ou retiré par la personne : on l'oublie.
      if (r.status === 404 || r.status === 410) await rest(`${table}?endpoint=eq.${id(s.endpoint)}`, 'DELETE');
      else if (!r.ok) console.error('Refus du service de notification', r.status, await r.text());
      return r.status;
    } catch (e) { console.error(e); return 0; }
  };
  const [statuses, woken] = await Promise.all([
    Promise.all(subs.map(s => push('push_subscriptions', s, text))),
    Promise.all(widgets.map(s => push('widget_push', s, null, 'fil'))),
  ]);
  return Response.json({ statuses, widgets: woken });
});
