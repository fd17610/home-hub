// Va lire une page de recette à la place du téléphone, que les sites de cuisine refusent d'ouvrir à une autre application.
import { findRecipe, privateIp, publicUrl } from './parse.ts';

declare const Deno: {
  env: { get(k: string): string | undefined }; serve(f: (r: Request) => Promise<Response>): void;
  resolveDns(h: string, t: 'A' | 'AAAA'): Promise<string[]>;
};

const CORS = {
  'Access-Control-Allow-Origin': 'https://fd17610.github.io', Vary: 'Origin',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version', 'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });
const MAX = 4_000_000;

/** Seules les personnes d'un foyer peuvent s'en servir : la base vérifie leur session. */
async function allowed(req: Request): Promise<boolean> {
  const authorization = req.headers.get('authorization'), apikey = req.headers.get('apikey');
  if (!authorization || !apikey) return false;
  const r = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/household_users?select=household_id&limit=1', { headers: { authorization, apikey } });
  return r.ok && ((await r.json()) as unknown[]).length > 0;
}

async function page(start: URL): Promise<string | null> {
  let u: URL | null = start;
  const signal = AbortSignal.timeout(12_000);
  for (let hop = 0; hop < 5 && u; hop++) {
    const host = u.hostname;
    const ips = (await Promise.all((['A', 'AAAA'] as const).map(t => Deno.resolveDns(host, t).catch(() => [] as string[])))).flat();
    if (ips.some(privateIp)) return null;
    const r: Response = await fetch(u, { redirect: 'manual', signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RecipeImport/1.0)', Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'fr-FR,fr;q=0.9' } });
    const to = r.headers.get('location');
    if (r.status >= 300 && r.status < 400 && to) { await r.body?.cancel(); u = publicUrl(new URL(to, u).href); continue; }
    if (!r.ok || !r.body || !/html/i.test(r.headers.get('content-type') ?? '')) { await r.body?.cancel(); console.warn('Page refusée', host, r.status); return null; }
    const parts: Uint8Array[] = [];
    let size = 0;
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); size += value.length;
      if (size > MAX) { await reader.cancel(); break; }
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const p of parts) { all.set(p, at); at += p.length; }
    const head = new TextDecoder('latin1').decode(all.subarray(0, 2048));
    const charset = /charset=["']?([\w-]+)/i.exec(r.headers.get('content-type') ?? '')?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1] ?? 'utf-8';
    try { return new TextDecoder(charset).decode(all); } catch { return new TextDecoder().decode(all); }
  }
  return null;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Méthode refusée' }, 405);
  if (!await allowed(req)) return json({ error: 'Accès refusé' }, 401);
  const { url } = await req.json().catch(() => ({})) as { url?: unknown };
  const u = typeof url === 'string' && url.length < 2000 ? publicUrl(url) : null;
  if (!u) return json({ error: 'adresse' });
  try {
    const html = await page(u);
    if (html === null) return json({ error: 'site' });
    const recipe = findRecipe(html);
    return json(recipe ? { recipe } : { error: 'recette' });
  } catch (e) { console.error(e); return json({ error: 'site' }); }
});
