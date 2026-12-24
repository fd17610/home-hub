import type { Op } from './store';
import type { Data, Household, Id, Ingredient, Meal, Place, Recipe, ShoppingItem, StockItem } from './types';

// ─── Dates ──────────────────────────────────────────────────
const parse = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const addDays = (d: string, n: number) => new Date(parse(d) + n * 86400000).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((parse(b) - parse(a)) / 86400000);
/** Lundi de la semaine */
export const weekOf = (d: string) => addDays(d, -((new Date(parse(d)).getUTCDay() + 6) % 7));

// ─── Lecture des ingrédients ────────────────────────────────
const FRACTIONS: Record<string, string> = { '½': '1/2', '¼': '1/4', '¾': '3/4', '⅓': '1/3', '⅔': '2/3' };
const UNITS: [RegExp, string, number?][] = [
  [/^(kg|kilos?|kilogrammes?)$/, 'kg'], [/^(g|gr|grammes?)$/, 'g'], [/^(mg)$/, 'g', .001],
  [/^(ml|millilitres?)$/, 'ml'], [/^(cl|centilitres?)$/, 'cl'], [/^(dl|décilitres?)$/, 'cl', 10], [/^(l|litres?)$/, 'l'],
  [/^(c\.? ?à ?s(oupe)?\.?|càs|cas|cs|(cuillères?|cuilleres?|cuill?\.?) (à|a) soupe)$/, 'c. à soupe'],
  [/^(c\.? ?à ?c(afé)?\.?|càc|cac|cc|(cuillères?|cuilleres?|cuill?\.?) (à|a) caf[ée])$/, 'c. à café'],
  [/^pincées?$/, 'pincée'], [/^sachets?$/, 'sachet'], [/^bo[iî]tes?$/, 'boîte'], [/^gousses?$/, 'gousse'], [/^tranches?$/, 'tranche'],
  [/^paquets?$/, 'paquet'], [/^pots?$/, 'pot'], [/^briques?$/, 'brique'], [/^bouquets?$/, 'bouquet'], [/^brins?$/, 'brin'],
  [/^verres?$/, 'verre'], [/^feuilles?$/, 'feuille'], [/^bouteilles?$/, 'bouteille'],
];
const NUM = String.raw`\d+ \d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?`;
// L'unité la plus longue d'abord : « cuillères à soupe » avant « c ».
const UNIT = String.raw`(?:cuill[èe]res?|cuill?\.?) (?:à|a) (?:soupe|caf[ée])|c\.? ?à ?(?:soupe|café|s\.?|c\.?)|càs|càc|cas|cac|cs|cc|kilogrammes?|kilos?|kg|grammes?|gr|mg|g|millilitres?|ml|centilitres?|cl|décilitres?|dl|litres?|l|pincées?|sachets?|bo[iî]tes?|gousses?|tranches?|paquets?|pots?|briques?|bouquets?|brins?|verres?|feuilles?|bouteilles?`;
const HEAD = new RegExp(String.raw`^(${NUM})(?: ?(?:à|-|–) ?(${NUM}))?(?: ?(${UNIT})(?=\s|$)|(?=\s|$))\s*(?:de |d'|du |des )?(.*)$`, 'i');
const TAIL = new RegExp(String.raw`^(.+?)[\s:,(]+(${NUM}) ?(${UNIT})\)?$`, 'i');
const TAIL_COUNT = new RegExp(String.raw`^(.+?)\s*(?::|x|×)\s*(${NUM})$`, 'i');

const number = (s: string) => s.split(' ').reduce((t, p) => { const [a, b] = p.replace(',', '.').split('/').map(Number); return t + (b ? a / b : a); }, 0);
const round = (n: number) => Math.round(n * 1000) / 1000;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const unitOf = (s?: string): [string, number] => {
  if (!s) return ['', 1];
  const u = UNITS.find(([r]) => r.test(s.toLowerCase()));
  return u ? [u[1], u[2] ?? 1] : ['', 1];
};

/** « 200 g de farine », « 3 œufs », « Lait : 1/2 l », « sel ». Renvoie null pour une ligne vide. */
export function parseIngredient(line: string): Ingredient | null {
  const s = line.replace(/[’`]/g, "'").replace(/(\d)?([½¼¾⅓⅔])/g, (_, n, f) => (n ? n + ' ' : '') + FRACTIONS[f])
    .replace(/^[\s•*·–-]+/, '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const h = HEAD.exec(s);
  if (h && h[4].trim()) {
    const [unit, k] = unitOf(h[3]);
    const qty = round(number(h[2] ?? h[1]) * k);
    if (Number.isFinite(qty) && qty > 0 && qty < 1e6) return { name: cap(h[4].trim()).slice(0, 120), qty, unit };
  }
  const t = TAIL.exec(s) ?? TAIL_COUNT.exec(s);
  if (t) {
    const [unit, k] = unitOf(t[3]);
    const qty = round(number(t[2]) * k);
    if (Number.isFinite(qty) && qty > 0 && qty < 1e6) return { name: cap(t[1].trim()).slice(0, 120), qty, unit };
  }
  return { name: cap(s).slice(0, 120), qty: null, unit: '' };
}
export const parseIngredients = (text: string) => text.split('\n').map(parseIngredient).filter(i => i !== null);

// ─── Quantités ──────────────────────────────────────────────
const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const INVARIABLE = /^(|kg|g|ml|cl|l|c\. à .*)$/;
/** « 1,5 kg », « 2 boîtes », « 3 » ; vide si la quantité n'est pas connue. */
export const quantity = (qty: number | null | undefined, unit = ''): string =>
  qty == null ? '' : `${nf.format(qty)}${unit ? ' ' + (qty >= 2 && !INVARIABLE.test(unit) ? unit + 's' : unit) : ''}`;
export const ingredientLine = (i: Ingredient) => {
  const q = quantity(i.qty, i.unit);
  if (!q) return i.name;
  if (!i.unit) return `${q} ${i.name}`;
  return `${q} ${/^[aeiouyhâàéèêëîïôœ]/i.test(i.name) ? "d'" : 'de '}${i.name.charAt(0).toLowerCase() + i.name.slice(1)}`;
};
export const scale = (i: Ingredient, from: number, to: number): Ingredient => ({ ...i, qty: i.qty == null ? null : round(i.qty * to / from) });

/** Grammes et kilos se cumulent, centilitres et litres aussi ; le reste seulement avec la même unité. */
const BASE: Record<string, [string, number]> = { kg: ['g', 1000], g: ['g', 1], l: ['ml', 1000], cl: ['ml', 10], ml: ['ml', 1] };
const base = (unit: string): [string, number] => BASE[unit] ?? [unit, 1];
export function nice(qty: number, dim: string): { qty: number; unit: string } {
  if (dim === 'g') return qty >= 1000 ? { qty: round(qty / 1000), unit: 'kg' } : { qty: round(qty), unit: 'g' };
  if (dim === 'ml') return qty >= 1000 ? { qty: round(qty / 1000), unit: 'l' } : qty >= 10 ? { qty: round(qty / 10), unit: 'cl' } : { qty: round(qty), unit: 'ml' };
  return { qty: round(qty), unit: dim };
}

/** Même produit malgré les accents, les pluriels et les petits mots : « Pommes de terre » = « pomme de terre ». */
export const productKey = (name: string) => name.toLowerCase().replace(/œ/g, 'oe').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/\(.*?\)/g, ' ').split(/[^a-z0-9%]+/).filter(w => w && !/^(de|d|du|des|la|le|les|l|a|au|aux|en)$/.test(w))
  .map(w => (w.length > 3 ? w.replace(/[sx]$/, '') : w)).join(' ');

/** Mots qui font un autre produit : le lait de coco n'est pas du lait, la compote n'est pas une pomme. */
const OTHER = new Set('coco brisee feuilletee sablee pizza terre jus sauce soupe compote confiture sirop coulis concentre bouillon poudre glace sec seche chip biscuit gateau tartiner dessert vapeur amande soja cacahuete mie epice campagne foie chevre'.split(' '));
/** La couleur ne change rien à un oignon, mais tout à un haricot ou à un fromage. */
const COLORED = /^(haricot|fromage|chocolat)$/, COLOR = /^(rouge|vert|verte|blanc|blanche|noir|noire|beurre)$/;
/** Un même usage en cuisine, quel que soit le nom sur l'emballage. */
const SAME: [RegExp, string][] = [
  [/^(spaghetti|tagliatelle|macaroni|penne|coquillette|farfalle|fusilli|linguine|torsade)( .*)?$/, 'pate'],
  [/^(fromage rape|(gruyere|emmental|comte|mozzarella|cheddar)( rapee?)?)$/, 'fromage'],
  [/^(steak|boeuf|viande)( .*)? hachee?( .*)?$|^steak$/, 'viande hachee'],
  [/^(blanc|filet|cuisse|pilon|escalope|haut cuisse|aiguillette)s? poulet$/, 'poulet'],
  [/^(cabillaud|colin|merlu|dorade|daurade|thazard|vivaneau|lieu)( .*)?$/, 'poisson'],
  [/^(filet|pave|darne)s? (saumon|poisson)$/, '$2'],
  [/^(laitue|batavia|romaine|scarole)$/, 'salade'], [/^potiron$|^potimarron$|^citrouille$/, 'giraumon'],
];
const useKey = (name: string) => { const k = productKey(name); for (const [r, to] of SAME) if (r.test(k)) return k.replace(r, to); return k; };
/** « Crème fraîche » peut servir de « crème », « lait demi-écrémé » de « lait ». */
export function usable(stock: string, ingredient: string): boolean {
  const a = useKey(stock), b = useKey(ingredient);
  if (!a || !b) return false;
  if (a === b) return true;
  const x = a.split(' '), y = b.split(' '), [small, big] = x.length < y.length ? [x, y] : [y, x];
  return small.every(w => big.includes(w)) && !big.some(w => !small.includes(w) && (OTHER.has(w) || (COLOR.test(w) && big.some(x => COLORED.test(x)))));
}

// ─── Rayons ─────────────────────────────────────────────────
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const words = (s: string) => new Set(s.split(' '));
const FOODS: [RegExp, Set<string>][] = [
  [/surgel/, words('surgele glace glacon')],
  [/boisson/, words('eau jus biere vin soda sirop limonade the cafe')],
  [/legume/, words('carotte tomate oignon ail echalote poireau courgette aubergine poivron concombre salade laitue epinard brocoli chou fleur navet radi celeri champignon avocat haricot poi patate igname manioc christophine giraumon plantain persil coriandre basilic menthe ciboulette cive gingembre piment')],
  [/fruit/, words('pomme banane mangue ananas orange citron clementine poire raisin fraise framboise peche abricot melon pasteque kiwi goyave maracuja')],
  [/frais|cremerie|boucherie/, words('lait beurre creme yaourt fromage gruyere emmental comte mozzarella parmesan feta chevre ricotta mascarpone oeuf jambon lardon poulet boeuf porc veau agneau dinde steak saucisse chorizo viande poisson saumon thon cabillaud crevette morue pate brisee feuilletee tofu')],
  [/epicerie/, words('riz pate spaghetti tagliatelle macaroni semoule quinoa lentille farine sucre sel poivre huile vinaigre moutarde mayonnaise ketchup conserve concentre coulis bouillon cube levure chocolat miel confiture cereale pain biscotte biscuit curry paprika cumin cannelle epice noix amande olive mais chiche coco vanille maizena colombo')],
];
/** Rayon déjà choisi pour ce produit, sinon déduit de son nom. */
export function aisleFor(d: Data, name: string, aisles: string[]): { aisle: string; store: string } {
  const key = productKey(name);
  let last: ShoppingItem | undefined;
  for (const i of d.shopping_items) if (productKey(i.name) === key && (!last || i.created_at > last.created_at)) last = i;
  if (last) return { aisle: last.aisle, store: last.store };
  const ws = key.split(' ');
  // « Pâte brisée » est au frais, « pâtes » à l'épicerie ; « lait de coco » et « maïs en boîte » aussi.
  const forced = /^pate (brisee|feuilletee|sablee|pizza)/.test(key) ? /frais/ : /^(pate|lait coco|thon|creme coco|pomme terre|haricot rouge)$/.test(key)
    ? (key === 'pomme terre' ? /legume/ : /epicerie/) : ws.includes('surgele') ? /surgel/ : null;
  const kind = forced ?? FOODS.find(([, s]) => s.has(ws[0]))?.[0] ?? FOODS.find(([, s]) => ws.some(w => s.has(w)))?.[0];
  const find = (r: RegExp) => aisles.find(a => r.test(plain(a)));
  const aisle = (kind && (find(kind) ?? (/legume|fruit/.test(kind.source) ? find(/legume|fruit/) ?? find(/frais/) : undefined))) ?? find(/autre/) ?? aisles[aisles.length - 1] ?? 'Autres';
  return { aisle, store: 'Tous' };
}
/** « Autres » ne compte que si l'article a une quantité, donc vient sans doute d'une recette. */
export const isFood = (i: ShoppingItem) => !/hygi|entretien|menage|maison|bebe|animal|animaux|pharmacie|beaute/.test(plain(i.aisle)) && (i.qty != null || !/autre/.test(plain(i.aisle)));
export const placeFor = (aisle: string): Place => (/surgel/.test(plain(aisle)) ? 'congelateur' : /frais|fruit|legume|cremerie|boucherie|poisson|viande/.test(plain(aisle)) ? 'frigo' : 'placard');

// ─── Du planning à la liste de courses ──────────────────────
export interface Need {
  key: string; name: string; qty: number | null; unit: string; aisle: string; store: string;
  /** coché d'office */
  buy: boolean; note: string;
  /** ligne de la liste à compléter plutôt qu'à doubler */
  merge?: ShoppingItem;
}
const SMALL = new Set(['c. à soupe', 'c. à café', 'pincée', 'brin', 'feuille']);
const STAPLES = /^(sel|poivre|sel poivre|sel et poivre|huile.*|vinaigre.*|epice.*|eau)$/;

const recipeOf = (d: Data, m: Meal): Recipe | undefined => (m.recipe_id ? d.recipes.find(r => r.id === m.recipe_id) : undefined);
/** Parts dont les ingrédients restent à passer dans la liste */
export const toList = (d: Data, m: Meal, today: string) => (!m.done && m.date >= today && recipeOf(d, m) ? Math.max(0, m.servings - m.listed) : 0);

function sum(d: Data, meals: Meal[], parts: (m: Meal) => number) {
  const out = new Map<string, { key: string; name: string; dim: string; qty: number | null }>();
  for (const m of meals) {
    const r = recipeOf(d, m), n = parts(m);
    if (!r || !n) continue;
    for (const i of r.ingredients) {
      const key = productKey(i.name) || i.name.toLowerCase(), [dim, k] = i.qty == null ? ['', 1] : base(i.unit);
      const id = `${key}|${i.qty == null ? '?' : dim}`, cur = out.get(id);
      const qty = i.qty == null ? null : i.qty * k * n / r.servings;
      if (cur) cur.qty = cur.qty == null || qty == null ? cur.qty : cur.qty + qty;
      else out.set(id, { key, name: i.name, dim, qty });
    }
  }
  return out;
}

/** Ce qu'il faut acheter pour ces repas, une fois retirés les réserves et ce qui est déjà dans la liste. */
export function shoppingNeeds(d: Data, meals: Meal[], today: string, aisles: string[]): Need[] {
  const needs = sum(d, meals, m => toList(d, m, today));
  // Les repas déjà passés dans la liste comptent aussi sur les réserves.
  const reserved = sum(d, d.meals.filter(m => !m.done && m.date >= today), m => Math.min(m.listed, m.servings));
  const counted = new Set([...needs.values()].filter(n => n.qty != null).map(n => n.key));
  const out: Need[] = [];
  for (const [id, n] of needs) {
    if (n.qty == null && counted.has(n.key)) continue;
    const stock = d.stock_items.filter(s => productKey(s.name) === n.key && (!s.expires || s.expires >= today) && s.qty !== 0);
    const pending = d.shopping_items.filter(i => !i.archived && !i.checked && productKey(i.name) === n.key);
    const same = (x: { qty?: number | null; unit?: string }) => n.qty != null && x.qty != null && base(x.unit ?? '')[0] === n.dim;
    const inStock = stock.filter(same).reduce((t, s) => t + s.qty! * base(s.unit)[1], 0);
    const free = Math.max(0, inStock - (reserved.get(id)?.qty ?? 0));
    const loose = stock.some(s => !same(s));
    const merge = pending.find(same);
    const { aisle, store } = merge ?? aisleFor(d, n.name, aisles);
    const need: Need = { key: id, name: n.name, qty: null, unit: '', aisle, store, buy: true, note: '', merge };
    if (n.qty != null) {
      const missing = n.qty - free > 1e-6 ? n.qty - free : 0;
      const whole = !SMALL.has(n.dim) && n.dim !== 'g' && n.dim !== 'ml';
      Object.assign(need, nice(whole ? Math.ceil(round(missing || n.qty)) : missing || n.qty, n.dim));
      if (!missing) { need.buy = false; need.note = 'Assez en réserve'; }
      else if (free > 0) { const f = nice(free, n.dim); need.note = `${quantity(f.qty, f.unit)} en réserve`; }
    }
    const near = need.buy && !stock.length && d.stock_items.find(s => (!s.expires || s.expires >= today) && s.qty !== 0 && usable(s.name, n.name));
    if (near) { need.buy = false; need.note = `${near.name} en réserve, à vérifier`; }
    if (need.buy && loose) { need.buy = false; need.note = 'En réserve, à vérifier'; }
    if (need.buy && pending.length && !merge) { need.buy = false; need.note = 'Déjà dans la liste'; }
    if (need.buy && merge) need.note = `S’ajoute à la liste (${quantity(merge.qty, merge.unit)})`;
    if (need.buy && !stock.length && !merge && (SMALL.has(need.unit) || STAPLES.test(n.key))) { need.buy = false; need.note = 'Petite quantité, à vérifier'; }
    out.push(need);
  }
  return out.sort((a, b) => Number(b.buy) - Number(a.buy) || a.name.localeCompare(b.name, 'fr'));
}

/** Écritures à faire quand la personne valide la liste proposée. */
export function listOps(household: Id, needs: Need[], meals: Meal[]): Op[] {
  const at = new Date().toISOString();
  const rows: ShoppingItem[] = needs.map(n => {
    if (n.merge) {
      const [dim, k] = base(n.unit), [, k2] = base(n.merge.unit ?? '');
      return { ...n.merge, ...nice(n.qty! * k + n.merge.qty! * k2, dim) };
    }
    // « 2 c. à soupe d'huile » n'aide pas en rayon : le nom suffit.
    const small = SMALL.has(n.unit);
    return { id: crypto.randomUUID(), household_id: household, name: n.name, aisle: n.aisle, store: n.store, checked: false, archived: false, qty: small ? null : n.qty, unit: small ? '' : n.unit, created_at: at };
  });
  const ops: Op[] = [];
  if (rows.length) ops.push({ table: 'shopping_items', type: 'upsert', rows });
  ops.push({ table: 'meals', type: 'upsert', rows: meals.map(m => ({ ...m, listed: Math.max(m.listed, m.servings) })) });
  return ops;
}

// ─── Frigo ──────────────────────────────────────────────────
export const PLACES: { value: Place; label: string }[] = [{ value: 'frigo', label: 'Frigo' }, { value: 'congelateur', label: 'Congélateur' }, { value: 'placard', label: 'Placard' }];
/** Produits à finir sous trois jours ou dépassés, les plus urgents d'abord. */
export const expiring = (items: StockItem[], today: string, within = 3) =>
  items.filter(s => s.expires && s.place !== 'congelateur' && daysBetween(today, s.expires) <= within).sort((a, b) => a.expires!.localeCompare(b.expires!));
export function expiryLabel(expires: string, today: string): string {
  const n = daysBetween(today, expires);
  if (n < -1) return `Dépassé depuis ${-n} jours`;
  if (n === -1) return 'Dépassé depuis hier';
  if (n === 0) return 'À finir aujourd’hui';
  if (n === 1) return 'À finir demain';
  if (n <= 14) return `Encore ${n} jours`;
  const [y, m, d] = expires.split('-').map(Number);
  return 'Jusqu’au ' + new Date(y, m - 1, d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(y !== Number(today.slice(0, 4)) && { year: 'numeric' }) });
}

export interface Idea { recipe: Recipe; /** à acheter, sel et autres bases mis à part */ missing: Ingredient[]; /** produits à finir que la recette utilise */ saves: StockItem[] }
/** Recettes faisables avec les réserves : d'abord celles qui sauvent un produit et demandent le moins d'achats. */
export function mealIdeas(d: Data, extra: Recipe[], people: number, today: string): Idea[] {
  const stock = d.stock_items.filter(s => (!s.expires || s.expires >= today) && s.qty !== 0);
  if (!stock.length) return [];
  const urgent = new Set(expiring(stock, today).map(s => s.id));
  const planned = new Set(d.meals.filter(m => !m.done && m.date >= today).map(m => productKey(m.title)));
  const own = new Set(d.recipes.map(r => productKey(r.name)));
  const out: (Idea & { rank: number })[] = [];
  for (const recipe of [...d.recipes, ...extra.filter(r => !own.has(productKey(r.name)))]) {
    if (planned.has(productKey(recipe.name))) continue;
    const main = recipe.ingredients.filter(i => !SMALL.has(i.unit) && !STAPLES.test(productKey(i.name)));
    const missing: Ingredient[] = [], saves = new Map<Id, StockItem>();
    for (const i of main) {
      const rows = stock.filter(s => usable(s.name, i.name));
      const need = scale(i, recipe.servings, people), [dim, k] = base(need.unit);
      const counted = rows.filter(s => need.qty != null && s.qty != null && base(s.unit)[0] === dim);
      // Quantité non suivie ou autre unité : on fait confiance au produit présent.
      const enough = rows.length > counted.length || counted.reduce((t, s) => t + s.qty! * base(s.unit)[1], 0) >= (need.qty ?? 0) * k - 1e-6;
      if (!rows.length || !enough) missing.push(i);
      for (const s of rows) if (urgent.has(s.id)) saves.set(s.id, s);
    }
    const have = main.length - missing.length;
    if (!have || missing.length > 3 || have < missing.length) continue;
    out.push({ recipe, missing, saves: [...saves.values()], rank: missing.length - 1.5 * saves.size - (own.has(productKey(recipe.name)) ? .5 : 0) });
  }
  return out.sort((a, b) => a.rank - b.rank || b.recipe.ingredients.length - a.recipe.ingredients.length || a.recipe.name.localeCompare(b.recipe.name, 'fr'));
}

export const ALERT_DAYS = ['Le jour même', 'La veille', '2 jours avant', '3 jours avant', '5 jours avant', '7 jours avant'].map((label, i) => ({ value: [0, 1, 2, 3, 5, 7][i], label }));
/** « la veille à 18 h », ou null si l'alerte est coupée. */
export const alertLabel = (h: Household): string | null => {
  const { alert_hour: hour = 18, alert_days: days = 1 } = h;
  return hour === null ? null : `${(ALERT_DAYS.find(a => a.value === days)?.label ?? `${days} jours avant`).toLowerCase()} à ${hour} h`;
};

/** Repas cuisiné : on retire ses ingrédients des réserves, les plus proches de la date d'abord. */
export function cookOps(d: Data, m: Meal): { ops: Op[]; undo: Op[]; used: number } {
  const r = recipeOf(d, m);
  const left = new Map<Id, number>(), touched = new Map<Id, StockItem>();
  for (const i of r?.ingredients ?? []) {
    if (i.qty == null) continue;
    const [dim, k] = base(i.unit), key = productKey(i.name);
    let need = i.qty * k * m.servings / r!.servings;
    const rows = d.stock_items.filter(s => s.qty != null && base(s.unit)[0] === dim && productKey(s.name) === key)
      .sort((a, b) => (a.expires ?? '9').localeCompare(b.expires ?? '9') || a.created_at.localeCompare(b.created_at));
    for (const s of rows) {
      if (need <= 1e-6) break;
      const have = left.get(s.id) ?? s.qty! * base(s.unit)[1], take = Math.min(have, need);
      if (!take) continue;
      left.set(s.id, have - take); touched.set(s.id, s); need -= take;
    }
  }
  const ops: Op[] = [{ table: 'meals', type: 'upsert', rows: [{ ...m, done: true }] }];
  const kept = [...touched.values()].filter(s => round(left.get(s.id)!) > 0);
  if (kept.length) ops.push({ table: 'stock_items', type: 'upsert', rows: kept.map(s => ({ ...s, qty: round(left.get(s.id)! / base(s.unit)[1]) })) });
  for (const s of touched.values()) if (!kept.includes(s)) ops.push({ table: 'stock_items', type: 'delete', match: { id: s.id } });
  const undo: Op[] = [{ table: 'meals', type: 'upsert', rows: [{ ...m, done: false }] }];
  if (touched.size) undo.push({ table: 'stock_items', type: 'upsert', rows: [...touched.values()] });
  return { ops, undo, used: touched.size };
}
