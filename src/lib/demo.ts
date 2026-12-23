import { addMonths, monthOf, today } from './calc';
import { addDays, parseIngredients } from './kitchen';
import type { Backend, Op } from './store';
import { applyOp } from './store';
import { emptyData, type Data, type Expense, type Month } from './types';

export const DEMO_HOUSEHOLD = 'demo';

/** Données fictives, toujours calées sur le mois en cours. */
export function demoData(): Data {
  const d = emptyData();
  const hh = DEMO_HOUSEHOLD, m0 = monthOf(today()), day = Number(today().slice(8));
  const at = (n: number) => `2026-01-01T00:00:${String(n).padStart(2, '0')}Z`;
  d.households = [{
    id: hh, name: 'Foyer de démonstration', invite_code: 'DEMO00000000',
    categories: ['Alimentation', 'Transport', 'Logement', 'Santé', 'Loisirs', 'Vêtements', 'Éducation', 'Épargne', 'Autres'],
    aisles: ['Frais', 'Épicerie', 'Boissons', 'Hygiène', 'Entretien', 'Surgelés', 'Autres'],
    stores: ['Carrefour', 'Leclerc', 'Pharmacie'], joint_account: true,
  }];
  d.members = [
    { id: 'marie', household_id: hh, user_id: 'demo', name: 'Marie', color: '#2a78d6', left_month: null, created_at: at(1) },
    { id: 'julien', household_id: hh, user_id: null, name: 'Julien', color: '#eb6834', left_month: null, created_at: at(2) },
  ];
  const old = addMonths(m0, -6);
  d.incomes = [
    { household_id: hh, member_id: 'marie', month: old, amount: 2600 },
    { household_id: hh, member_id: 'julien', month: old, amount: 2100 },
    { household_id: hh, member_id: 'marie', month: addMonths(m0, -2), amount: 2750 },
    { household_id: hh, member_id: 'julien', month: m0, amount: 1850 },
  ];
  d.budgets = [{ household_id: hh, month: old, amount: 1900 }];
  let n = 0;
  const add = (m: Month, dd: number, category: string, description: string, amount: number, paid_by: string | null, for_member: string | null = null) => {
    if (m === m0 && dd > day) dd = Math.max(1, day);
    const e: Expense = {
      id: 'e' + ++n, household_id: hh, date: m.slice(0, 8) + String(dd).padStart(2, '0'), category, description, amount,
      kind: for_member ? 'personal' : 'common', paid_by, for_member, created_at: `${m.slice(0, 8)}${String(dd).padStart(2, '0')}T12:00:${String(n % 60).padStart(2, '0')}Z`,
    };
    d.expenses.push(e);
  };
  [0, 14, -9, 22, 6, -12].forEach((v, i) => {
    const m = addMonths(m0, -i);
    add(m, 3, 'Logement', 'Loyer', 1120, null);
    add(m, 5, 'Logement', 'Électricité', 84 + v / 2, null);
    add(m, 6, 'Alimentation', 'Carrefour', 126.4 + v, 'marie');
    add(m, 9, 'Transport', 'Essence', 61.2 + v / 3, 'julien');
    add(m, 13, 'Alimentation', 'Leclerc', 98.75 - v, 'julien');
    add(m, 14, 'Santé', 'Pharmacie', 18.9, 'marie', 'marie');
    add(m, 17, 'Loisirs', 'Cinéma', 24, 'marie');
    add(m, 19, 'Vêtements', 'Baskets', 79.9, 'marie', 'julien');
    if (i) add(m, 24, 'Alimentation', 'Marché', 42.3 + v, 'marie');
    if (i % 2) add(m, 27, 'Loisirs', 'Restaurant', 58 + v, 'julien');
    d.deposits.push({ id: 'd' + i, household_id: hh, member_id: 'marie', month: m, date: m, amount: i ? 1050 : 600, created_at: at(i) });
    if (i) d.deposits.push({ id: 'dj' + i, household_id: hh, member_id: 'julien', month: m, date: m, amount: 850, created_at: at(i) });
  });
  const items: [string, string, string, boolean?][] = [
    ['Lait demi-écrémé', 'Frais', 'Carrefour'], ['Yaourts nature', 'Frais', 'Carrefour'], ['Comté', 'Frais', 'Leclerc'],
    ['Pâtes', 'Épicerie', 'Leclerc'], ['Café moulu', 'Épicerie', 'Carrefour', true], ['Eau pétillante', 'Boissons', 'Leclerc'],
    ['Dentifrice', 'Hygiène', 'Pharmacie'],
  ];
  d.shopping_items = items.map(([name, aisle, store, checked], i) => ({ id: 's' + i, household_id: hh, name, aisle, store, checked: !!checked, archived: false, created_at: at(i) }));
  ['Beurre', 'Œufs', 'Beurre', 'Riz', 'Lessive', 'Œufs', 'Beurre'].forEach((name, i) => d.shopping_items.push({
    id: 'a' + i, household_id: hh, name, aisle: name === 'Riz' ? 'Épicerie' : name === 'Lessive' ? 'Entretien' : 'Frais',
    store: 'Carrefour', checked: true, archived: true, created_at: at(i),
  }));
  d.loyalty_cards = [
    { id: 'c1', household_id: hh, store: 'Carrefour', number: '9135720001233', format: 'EAN13', color: '#1e5aa8', holder: 'marie', created_at: at(1) },
    { id: 'c2', household_id: hh, store: 'E.Leclerc', number: '2990000123457', format: 'CODE128', color: '#0b6cb0', holder: 'julien', created_at: at(2) },
    { id: 'c3', household_id: hh, store: 'Decathlon', number: '2094000567890', format: 'CODE128', color: '#3643ba', holder: null, created_at: at(3) },
  ];
  const last = (s: string) => d.expenses.filter(e => e.description === s).sort((a, b) => b.date.localeCompare(a.date))[0];
  const ago = (min: number) => new Date(Date.now() - min * 60000).toISOString();
  const msg = (id: string, author: string, body: string, min: number, expense_id: string | null = null) =>
    d.messages.push({ id, household_id: hh, author, body, expense_id, created_at: ago(min) });
  msg('m1', 'julien', 'C’était pour les invités ?', 190, last('Leclerc')?.id);
  msg('m2', 'marie', 'Oui, et j’ai pris de quoi faire samedi', 184);
  msg('m3', 'julien', 'Il manque du lait et des œufs', 42);
  d.recurring = [{ id: 'r1', household_id: hh, description: 'Loyer', category: 'Logement', amount: 1120, kind: 'common', paid_by: null, for_member: null, day: 3, next_month: addMonths(m0, 1), created_at: at(1) }];
  const recipe = (id: string, name: string, servings: number, text: string, steps = '') => d.recipes.push({ id, household_id: hh, name, servings, ingredients: parseIngredients(text), steps, created_at: at(1) });
  recipe('q', 'Quiche lorraine', 4, '1 pâte brisée\n200 g de lardons\n3 œufs\n20 cl de crème\n10 cl de lait\nsel', 'Précuire la pâte 10 minutes à 180 °C.\nMélanger œufs, crème et lait, ajouter les lardons dorés.\nVerser et cuire 35 minutes.');
  recipe('c', 'Colombo de poulet', 4, '800 g de poulet\n3 pommes de terre\n2 courgettes\n1 oignon\n2 c. à soupe de colombo\n20 cl de lait de coco');
  recipe('p', 'Pâtes à la tomate', 2, '250 g de pâtes\n400 g de tomates\n1 oignon\n2 c. à soupe d’huile d’olive');
  const t = today();
  const meal = (id: string, n: number, slot: 'midi' | 'soir', recipe_id: string | null, title: string) => d.meals.push({ id, household_id: hh, date: addDays(t, n), slot, recipe_id, title, servings: 2, listed: 0, done: false, created_at: at(1) });
  meal('k1', 0, 'soir', 'q', 'Quiche lorraine'); meal('k2', 1, 'midi', null, 'Restes'); meal('k3', 1, 'soir', 'c', 'Colombo de poulet');
  ([['Œufs', 6, '', 'frigo', 9], ['Crème', 20, 'cl', 'frigo', 1], ['Courgettes', 3, '', 'frigo', 2], ['Poulet', 500, 'g', 'congelateur', 60], ['Pâtes', 1, 'kg', 'placard', null]] as const)
    .forEach(([name, qty, unit, place, n], i) => d.stock_items.push({ id: 'k' + i, household_id: hh, name, qty, unit, place, expires: n === null ? null : addDays(t, n), created_at: at(i) }));
  return d;
}

/** En démo rien ne sort du navigateur. */
export class DemoBackend implements Backend {
  constructor(private data: Data) {}
  async load() { return this.data; }
  async push(op: Op) { this.data = applyOp(this.data, op); }
  subscribe() { return () => {}; }
}
