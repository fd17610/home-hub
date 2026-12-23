import { activeMembers, addMonths, monthOf } from './calc';
import type { Data, Expense, Id, Member } from './types';

export type Draft = Pick<Expense, 'amount' | 'description' | 'category' | 'kind' | 'paid_by' | 'for_member' | 'date'>;

/** Sans accents ni majuscules, en gardant la même longueur pour retrouver les positions. */
const fold = (s: string) => [...s].map(c => c.normalize('NFD')[0].toLowerCase()).join('').replace(/’/g, "'");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const iso = (y: number, m: number, d: number) => {
  const x = new Date(Date.UTC(y, m - 1, d));
  return x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : null;
};
const shift = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

const KEYWORDS: [RegExp, string][] = [
  [/\b(loyer|edf|elec\w*|eau|gaz|internet|box|assurance|airbnb|hotel)\b/, 'Logement'],
  [/\b(essence|gasoil|carburant|parking|peage|taxi|uber|bus|train|avion|garage|bateau)\b/, 'Transport'],
  [/\b(pharmacie|medecin|docteur|dentiste|kine|ordonnance|opticien)\b/, 'Santé'],
  [/\b(resto|restaurant|bar|cine\w*|concert|sortie|jeux?|sport|decathlon)\b/, 'Loisirs'],
  [/\b(chaussures?|vetements?|pantalon|robe|manteau|baskets)\b/, 'Vêtements'],
  [/\b(ecole|cantine|cours|livres?|formation)\b/, 'Éducation'],
  [/\b(courses?|super u|carrefour|leclerc|lidl|aldi|auchan|intermarche|boulangerie|pain|marche|boucherie|mcdo|pizzas?)\b/, 'Alimentation'],
];

/** Catégorie probable : le même libellé, puis les mêmes mots, puis quelques mots courants. */
export function guessCategory(d: Data, description: string): string {
  const all = d.households[0]?.categories ?? [];
  const fallback = all.includes('Autres') ? 'Autres' : all.at(-1) ?? 'Autres';
  const q = fold(description.trim());
  if (!q) return fallback;
  const past = [...d.expenses].sort((a, b) => b.date.localeCompare(a.date));
  const same = past.find(e => fold(e.description.trim()) === q);
  if (same) return same.category;
  const words = (s: string) => s.split(/[^a-z0-9]+/).filter(w => w.length > 2);
  const mine = new Set(words(q)), votes = new Map<string, number>();
  for (const e of past) if (words(fold(e.description)).some(w => mine.has(w))) votes.set(e.category, (votes.get(e.category) ?? 0) + 1);
  const best = [...votes].sort((a, b) => b[1] - a[1])[0];
  if (best) return best[0];
  return KEYWORDS.find(([r, c]) => r.test(q) && all.includes(c))?.[1] ?? fallback;
}

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const NUMBER = String.raw`\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+`;

/**
 * Lit une saisie rapide : « leclerc 42,50 », « resto 30 pour chloé hier »,
 * « loyer 1 200 compte commun ». Renvoie null sans montant.
 */
export function parseQuick(input: string, d: Data, me: Member | null, today: string): Draft | null {
  let text = input.replace(/\s+/g, ' ').trim();
  /** Retire un passage reconnu et renvoie ses groupes. */
  const take = (re: RegExp): RegExpExecArray | null => {
    const m = re.exec(fold(text));
    if (m) text = (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
    return m;
  };

  // Date, avant le montant : « 12/11 » n'est pas une somme.
  let date = today;
  let m: RegExpExecArray | null;
  if (take(/\bavant[- ]hier\b/)) date = shift(today, -2);
  else if (take(/\bhier\b/)) date = shift(today, -1);
  else if (take(/\baujourd'?hui\b/)) date = today;
  else if ((m = take(/\b(?:le )?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/))) {
    const y = m[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : Number(today.slice(0, 4));
    let x = iso(y, Number(m[2]), Number(m[1]));
    if (x && !m[3] && x > today) x = iso(y - 1, Number(m[2]), Number(m[1]));
    if (!x) return null;
    date = x;
  } else if ((m = take(/\ble (\d{1,2})(?![\d.,]| ?(?:€|eur))(?= |$)/))) {
    const [y, mo] = today.split('-').map(Number), n = Number(m[1]);
    const here = iso(y, mo, n);
    const [py, pm] = addMonths(monthOf(today), -1).split('-').map(Number);
    const x = here && here <= today ? here : iso(py, pm, n);
    if (!x) return null;
    date = x;
  } else if ((m = take(new RegExp(`\\b(${DAYS.join('|')})(?: dernier)?\\b`)))) {
    const back = (new Date(today + 'T00:00:00Z').getUTCDay() - DAYS.indexOf(m[1]) + 7) % 7;
    date = shift(today, -back);
  }

  // Personnes. Les noms les plus longs d'abord, pour ne pas couper « Anne-Marie ».
  const members = activeMembers(d, monthOf(date)).sort((a, b) => b.name.length - a.name.length);
  const names = members.map(x => esc(fold(x.name.trim()))).join('|') || '(?!)';
  const byName = (s: string): Id | null => members.find(x => fold(x.name.trim()) === s)?.id ?? null;
  const end = '(?![a-z0-9])';
  let paid_by: Id | null = me?.id ?? null, for_member: Id | null = null;
  if (d.households[0]?.joint_account && take(new RegExp(`\\b(?:payee? )?(?:(?:par|avec|sur|depuis) )?(?:le |la )?(?:compte|carte) commune?${end}`))) paid_by = null;
  else if ((m = take(new RegExp(`\\b(?:payee? )?par (moi|${names})${end}`)))) paid_by = m[1] === 'moi' ? me?.id ?? null : byName(m[1]);
  if ((m = take(new RegExp(`\\bpour (moi|${names})${end}`)))) for_member = m[1] === 'moi' ? me?.id ?? null : byName(m[1]);
  else if (take(/\b(?:perso|personnelle?|individuelle?)\b/)) for_member = me?.id ?? null;
  else take(/\b(?:pour nous(?: deux)?|en commun|commune?)\b/);

  // Montant : celui qui porte €, sinon celui à centimes, sinon le dernier nombre.
  const found = [...fold(text).matchAll(new RegExp(
    String.raw`(?<![\d.,a-z])(${NUMBER})(?:[.,](\d{1,2})(?!\d))?(?: ?(€|euros?\b|eur\b)(?: ?(\d{2})(?!\d))?)?(?![\d.,]*\d)(?!\s?(?:%|h\b|h\d|kg\b|g\b|cl\b|l\b|x\b))(?![a-z])`, 'g'))];
  const pick = found.findLast(x => x[3]) ?? found.findLast(x => x[2]) ?? found.at(-1);
  if (!pick) return null;
  const amount = Number(pick[1].replace(/\D/g, '') + '.' + (pick[2] ?? pick[4] ?? '0'));
  if (!(amount > 0) || amount >= 1e9) return null;
  text = text.slice(0, pick.index) + ' ' + text.slice(pick.index! + pick[0].length);

  const description = text.replace(/\s+/g, ' ').trim()
    .replace(/^(?:[-:,;+]|(?:chez|à|a|au|aux|de|du)(?= )|d['’])\s*/i, '')
    .replace(/(?:\s+(?:à|a|de|du|pour|chez|par|le)|\s*[-:,;=])$/i, '').trim().slice(0, 120);
  return {
    amount, date, paid_by, for_member, kind: for_member ? 'personal' : 'common',
    description: description && description[0].toUpperCase() + description.slice(1),
    category: guessCategory(d, description),
  };
}

/** Dans le fil, une phrase qui contient un nombre reste un message : seule une saisie courte devient une dépense. */
export function looksLikeExpense(input: string, x: Draft | null): x is Draft {
  if (!x || /[?!]/.test(input)) return false;
  const words = x.description.split(' ').filter(Boolean).length;
  if (!words) return /€|eur|,\d|\.\d/i.test(input);
  return words <= 4 && !/\b(?:je|j|tu|il|elle|on|nous|vous|est|suis|vers|dans|rdv|rendez)\b/i.test(fold(x.description));
}

/** « Il manque du lait et des œufs » devient deux articles. */
export function toItems(body: string): string[] {
  return body.split(/[\n,;.!]+|\s+et\s+/i).map(s => {
    let t = s.trim(), before: string;
    do {
      before = t;
      t = t.replace(/^(?:(?:il |y )?(?:nous |me |te )?(?:manque|faut|faudrait)|(?:tu peux|peux[- ]tu|pense[rz]? à|n['’]oublie pas)|(?:acheter?|racheter?|prend(?:re|s)?|ramener?|rapporter?)|(?:plus|du|de la|de l['’]|des|de|d['’]|le|la|les|l['’]|un|une))(?=\s|$|(?<=['’]))\s*/i, '');
    } while (t !== before && t);
    t = t.replace(/\s*(?:stp|svp|s['’]il te pla[iî]t|merci)\s*\??$/i, '').replace(/[\s?]+$/, '');
    return t && t[0].toUpperCase() + t.slice(1);
  }).filter(t => t.length > 1).map(t => t.slice(0, 120));
}

/** Les libellés les plus fréquents des trois derniers mois, pour les ajouter d'un appui. */
export function frequent(d: Data, today: string): string[] {
  const from = addMonths(monthOf(today), -3);
  const map = new Map<string, { s: string; n: number }>();
  for (const e of d.expenses) {
    const s = e.description.trim(), k = fold(s);
    if (!s || s.length > 18) continue;
    const c = map.get(k) ?? { s, n: 0 };
    c.n += e.date >= from ? 3 : 1; map.set(k, c);
  }
  return [...map.values()].filter(x => x.n > 1).sort((a, b) => b.n - a.n).slice(0, 5).map(x => x.s[0].toUpperCase() + x.s.slice(1));
}
