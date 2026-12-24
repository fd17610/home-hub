import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseIngredient } from '../src/lib/kitchen';
import { findLink } from '../src/lib/recipeLink';
import { findRecipe, privateIp, publicUrl } from '../supabase/functions/recette/parse';

const ld = (v: unknown) => `<html><head><title>Site</title><script type="application/ld+json">${typeof v === 'string' ? v : JSON.stringify(v)}</script></head></html>`;
const R = { '@type': 'Recipe', name: 'Quiche &amp; salade', recipeYield: '6 personnes', recipeIngredient: ['200 g de farine', '3 &oelig;ufs', '1/2&nbsp;l de lait'], recipeInstructions: [{ '@type': 'HowToStep', text: 'M&eacute;langer.' }, { '@type': 'HowToStep', text: '<p>Cuire.</p>' }] };

describe('lecture d’une page de recette', () => {
  it('lit la forme courante et décode les accents', () => {
    const r = findRecipe(ld(R))!;
    expect(r).toEqual({ name: 'Quiche & salade', servings: 6, ingredients: ['200 g de farine', '3 œufs', '1/2 l de lait'], steps: 'Mélanger.\nCuire.' });
    expect(r.ingredients.map(i => parseIngredient(i)!.qty)).toEqual([200, 3, .5]);
  });
  it('la trouve au milieu d’autres données, en @graph, en liste ou avec plusieurs types', () => {
    expect(findRecipe(ld({ '@graph': [{ '@type': 'WebSite', name: 'x' }, R] }))?.servings).toBe(6);
    expect(findRecipe(ld([{ '@type': 'BreadcrumbList' }, { ...R, '@type': ['Recipe', 'NewsArticle'] }]))?.servings).toBe(6);
    expect(findRecipe('<script type="application/ld+json">pas du json</script>' + ld({ '@type': 'WebPage', mainEntity: R }))?.servings).toBe(6);
  });
  it('accepte les variantes : sections, texte simple, nombre, JSON mal formé', () => {
    const sections = findRecipe(ld({ ...R, recipeYield: 4, recipeInstructions: [{ '@type': 'HowToSection', name: 'Pâte', itemListElement: [{ text: 'Pétrir' }] }] }))!;
    expect([sections.servings, sections.steps]).toEqual([4, 'Pâte\nPétrir']);
    expect(findRecipe(ld({ ...R, recipeYield: ['Pour 2', '2 parts'], recipeInstructions: 'Un<br>Deux' }))).toMatchObject({ servings: 2, steps: 'Un\nDeux' });
    expect(findRecipe(ld('{"@type":"Recipe","name":"A","recipeIngredient":["sel"],"recipeInstructions":"un\ndeux"}'))?.name).toBe('A');
    expect(findRecipe(ld({ ...R, recipeYield: '1000 g' }))?.servings).toBeNull();
  });
  it('lit aussi les anciens sites, et refuse une page sans recette', () => {
    expect(findRecipe('<h1>Crêpes</h1><span itemprop="recipeYield">4 pers.</span><li itemprop="recipeIngredient">250 g de <b>farine</b></li><li itemprop="recipeIngredient">4 œufs</li>')).toMatchObject({ name: 'Crêpes', servings: 4, ingredients: ['250 g de farine', '4 œufs'] });
    expect(findRecipe('<h1>Accueil</h1>')).toBeNull();
    expect(findRecipe(ld({ '@type': 'Recipe', name: 'Vide' }))).toBeNull();
  });
});

describe('adresses', () => {
  it('extrait le lien d’un texte partagé', () => {
    expect(findLink('Ma recette https://site.fr/quiche?a=1. À tester')).toBe('https://site.fr/quiche?a=1');
    expect(findLink('quiche')).toBeNull();
  });
  it('n’atteint que des sites publics', () => {
    expect(publicUrl('https://www.site.fr/recette')?.hostname).toBe('www.site.fr');
    for (const u of ['http://localhost/', 'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://169.254.169.254/x', 'https://a.internal/', 'https://site.fr:8080/', 'https://u:p@site.fr/', 'file:///etc/passwd', 'ftp://site.fr/', 'db']) expect(publicUrl(u), u).toBeNull();
    for (const ip of ['10.1.2.3', '127.0.0.1', '169.254.169.254', '172.20.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) expect(privateIp(ip), ip).toBe(true);
    for (const ip of ['93.184.216.34', '172.32.0.1', '2606:4700::1111']) expect(privateIp(ip), ip).toBe(false);
  });
});

describe('fonction recette', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  const start = async (web: (u: string) => Response, member = true, ip = '93.184.216.34') => {
    let handler!: (r: Request) => Promise<Response>;
    const seen: string[] = [];
    vi.stubGlobal('Deno', { env: { get: () => 'https://base.test' }, serve: (f: typeof handler) => { handler = f; }, resolveDns: async (_: string, t: string) => (t === 'A' ? [ip] : []) });
    vi.stubGlobal('fetch', async (u: string | URL) => { const s = String(u); if (s.startsWith('https://base.test')) return Response.json(member ? [{ household_id: 'h' }] : []); seen.push(s); return web(s); });
    await import('../supabase/functions/recette/index');
    const call = async (url: unknown, headers: Record<string, string> = { authorization: 'Bearer x', apikey: 'k' }) => { const r = await handler(new Request('https://f.test/', { method: 'POST', headers, body: JSON.stringify({ url }) })); return [r.status, await r.json()]; };
    return { call, seen };
  };
  const html = (body: string | Uint8Array<ArrayBuffer>, type = 'text/html') => new Response(body, { headers: { 'content-type': type } });
  it('répond aux membres d’un foyer seulement', async () => {
    const { call, seen } = await start(() => html(ld(R)), false);
    expect((await call('https://site.fr/'))[0]).toBe(401);
    expect((await call('https://site.fr/', {}))[0]).toBe(401);
    expect(seen).toEqual([]);
  });
  it('suit une redirection publique, jamais vers un réseau interne', async () => {
    const { call, seen } = await start(u => (u.endsWith('/a') ? new Response(null, { status: 302, headers: { location: '/b' } }) : u.endsWith('/piege') ? new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }) : html(ld(R))));
    expect(await call('https://site.fr/a')).toMatchObject([200, { recipe: { servings: 6 } }]);
    expect(await call('https://site.fr/piege')).toEqual([200, { error: 'site' }]);
    expect(seen).toEqual(['https://site.fr/a', 'https://site.fr/b', 'https://site.fr/piege']);
    expect(await call('http://127.0.0.1/')).toEqual([200, { error: 'adresse' }]);
  });
  it('refuse un nom qui mène à une adresse interne', async () => {
    const { call, seen } = await start(() => html(ld(R)), true, '10.0.0.5');
    expect(await call('https://piege.fr/')).toEqual([200, { error: 'site' }]); expect(seen).toEqual([]);
  });
  it('explique un site fermé ou une page sans recette, et lit les vieux encodages', async () => {
    expect(await (await start(() => new Response('non', { status: 403 }))).call('https://site.fr/')).toEqual([200, { error: 'site' }]); vi.resetModules();
    expect(await (await start(() => html('<h1>x</h1>'))).call('https://site.fr/')).toEqual([200, { error: 'recette' }]); vi.resetModules();
    const latin = Uint8Array.from(ld({ ...R, name: 'Crêpes' }), c => c.charCodeAt(0));
    expect(await (await start(() => html(latin, 'text/html; charset=iso-8859-1'))).call('https://site.fr/')).toMatchObject([200, { recipe: { name: 'Crêpes' } }]);
  });
});
