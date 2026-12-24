// Lit une recette dans une page web, à partir des données que les sites publient pour les moteurs de recherche (schema.org/Recipe).
export interface Found { name: string; servings: number | null; ingredients: string[]; steps: string }

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', agrave: 'à', acirc: 'â', ccedil: 'ç', icirc: 'î', iuml: 'ï', ocirc: 'ô', ouml: 'ö', ugrave: 'ù', ucirc: 'û', uuml: 'ü', oelig: 'œ', Eacute: 'É', Agrave: 'À', OElig: 'Œ', deg: '°', rsquo: '’', lsquo: '‘', laquo: '«', raquo: '»', hellip: '…', ndash: '–', mdash: '—', frac12: '½', frac14: '¼', frac34: '¾' };
const decode = (s: string) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => {
  const n = hex ? parseInt(hex, 16) : dec ? Number(dec) : 0;
  if (n) return n <= 0x10ffff ? String.fromCodePoint(n) : '';
  return NAMED[name] ?? all;
});
/** Texte simple : balises retirées, retours à la ligne gardés. Deux passages, car certains sites encodent deux fois. */
const text = (v: unknown): string => typeof v !== 'string' && typeof v !== 'number' ? '' :
  decode(decode(String(v)).replace(/<(?:br|\/p|\/li|\/div|\/h\d)[^>]*>/gi, '\n').replace(/<[^>]*>/g, ''))
    .replace(/[ \t\u00a0\u202f]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').trim();
const line = (v: unknown) => text(v).replace(/\s+/g, ' ');

type Node = Record<string, unknown>;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null ? [] : [v]);
const isRecipe = (n: Node) => list(n['@type']).some(t => typeof t === 'string' && /(^|\/)Recipe$/.test(t));
function* nodes(v: unknown, depth = 0): Generator<Node> {
  if (depth > 8 || v === null || typeof v !== 'object') return;
  if (Array.isArray(v)) { for (const x of v) yield* nodes(x, depth + 1); return; }
  yield v as Node;
  for (const x of Object.values(v)) yield* nodes(x, depth + 1);
}

function stepsOf(v: unknown): string[] {
  return list(v).flatMap(s => {
    if (typeof s === 'string') return text(s).split('\n');
    const n = s as Node;
    if (n?.itemListElement) return [...(n.name ? [line(n.name)] : []), ...stepsOf(n.itemListElement)];
    return text(n?.text ?? n?.name).split('\n');
  }).map(s => s.trim()).filter(Boolean);
}
const servingsOf = (v: unknown): number | null => {
  const ns = list(v).map(x => Number(/\d+/.exec(line(typeof x === 'object' ? (x as Node)?.value : x))?.[0])).filter(n => n >= 1 && n <= 50);
  return ns[0] ?? null;
};

export function findRecipe(html: string): Found | null {
  const made: Found[] = [];
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    const raw = m[1].replace(/^\s*(?:<!--|\/\/\s*<!\[CDATA\[|<!\[CDATA\[)/, '').replace(/(?:-->|\/\/\s*\]\]>|\]\]>)\s*;?\s*$/, '').trim();
    let data: unknown;
    // Des retours à la ligne bruts dans un texte rendent le JSON invalide : on les remplace.
    try { data = JSON.parse(raw); } catch { try { data = JSON.parse(raw.replace(/[\u0000-\u001f]+/g, ' ')); } catch { continue; } }
    for (const n of nodes(data)) {
      if (!isRecipe(n)) continue;
      made.push({ name: line(list(n.name)[0]), servings: servingsOf(n.recipeYield ?? n.yield), ingredients: list(n.recipeIngredient ?? n.ingredients).flatMap(i => text(i).split('\n')).map(s => s.trim()).filter(Boolean), steps: stepsOf(n.recipeInstructions).join('\n') });
    }
  }
  // Sites plus anciens : les mêmes informations sont posées dans les balises de la page.
  const props = (p: string) => [...html.matchAll(new RegExp(String.raw`<(\w+)\b[^>]*itemprop\s*=\s*["'](?:${p})["'][^>]*>([\s\S]*?)<\/\1\s*>`, 'gi'))].map(m => m[2]);
  if (!made.some(r => r.ingredients.length)) {
    const ingredients = props('recipeIngredient|ingredients').map(line).filter(Boolean);
    const title = /<h1\b[^>]*>([\s\S]*?)<\/h1/i.exec(html) ?? /<title[^>]*>([\s\S]*?)<\/title/i.exec(html);
    if (ingredients.length) made.push({ name: line(title?.[1]), servings: servingsOf(props('recipeYield')[0]), ingredients, steps: stepsOf(props('recipeInstructions')).join('\n') });
  }
  const best = made.sort((a, b) => b.ingredients.length - a.ingredients.length)[0];
  if (!best?.ingredients.length) return null;
  return { name: best.name.slice(0, 120), servings: best.servings, ingredients: best.ingredients.slice(0, 100).map(s => s.slice(0, 200)), steps: best.steps.slice(0, 9500) };
}

/** Adresse publique seulement : la fonction ne doit pas servir à atteindre un réseau interne. */
export function publicUrl(s: string): URL | null {
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  const h = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password) return null;
  // Toute adresse numérique (IPv4 ou IPv6) et tout nom local sont refusés.
  if (!/^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/.test(h) || /\.(local|localhost|internal|intranet|lan|home|corp|arpa|test|invalid)$/.test(h)) return null;
  return u;
}
/** Adresses réservées aux réseaux internes */
export const privateIp = (ip: string) => {
  const v4 = /(?:^|:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip);
  if (v4) { const [a, b] = [Number(v4[1]), Number(v4[2])]; return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19)); }
  return !/^[23]/.test(ip); // en IPv6, seules les adresses 2000::/3 sont publiques
};
