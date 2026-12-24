import { describe, expect, it } from 'vitest';
import { addDays, aisleFor, cookOps, expiring, expiryLabel, ingredientLine, listOps, mealIdeas, parseIngredient, productKey, shoppingNeeds, usable, weekOf } from '../src/lib/kitchen';
import { BASE_RECIPES } from '../src/lib/baseRecipes';
import { applyOp } from '../src/lib/store';
import { emptyData, type Data, type Meal, type StockItem } from '../src/lib/types';

const T = '2026-12-23', AISLES = ['Frais', 'Épicerie', 'Boissons', 'Hygiène', 'Entretien', 'Surgelés', 'Autres'];
const p = (s: string) => { const i = parseIngredient(s); return i && [i.name, i.qty, i.unit]; };

describe('ingrédients', () => {
  it('lit les écritures courantes', () => {
    expect(p('200 g de farine')).toEqual(['Farine', 200, 'g']);
    expect(p('- 200g farine')).toEqual(['Farine', 200, 'g']);
    expect(p('3 œufs')).toEqual(['Œufs', 3, '']);
    expect(p('1/2 l de lait')).toEqual(['Lait', .5, 'l']);
    expect(p('1½ litre d’eau')).toEqual(['Eau', 1.5, 'l']);
    expect(p('2 cuillères à soupe d’huile d’olive')).toEqual(["Huile d'olive", 2, 'c. à soupe']);
    expect(p('1 c. à café de sel')).toEqual(['Sel', 1, 'c. à café']);
    expect(p('2 cs de colombo')).toEqual(['Colombo', 2, 'c. à soupe']);
    expect(p('2 à 3 carottes')).toEqual(['Carottes', 3, '']);
    expect(p('1,5 kg de pommes de terre')).toEqual(['Pommes de terre', 1.5, 'kg']);
    expect(p('2 dl de crème')).toEqual(['Crème', 20, 'cl']);
    expect(p('2 gousses d\'ail')).toEqual(['Ail', 2, 'gousse']);
    expect(p('Farine : 200 g')).toEqual(['Farine', 200, 'g']);
    expect(p('Lait (50 cl)')).toEqual(['Lait', 50, 'cl']);
    expect(p('Œufs x 6')).toEqual(['Œufs', 6, '']);
    expect(p('sel, poivre')).toEqual(['Sel, poivre', null, '']);
    expect(p('  ')).toBeNull();
  });
  it('ne prend pas un nom de produit pour une quantité', () => {
    expect(p('7up')).toEqual(['7up', null, '']);
    expect(p('Lait 1/2 écrémé')).toEqual(['Lait 1/2 écrémé', null, '']);
    expect(p('4 gros oignons')).toEqual(['Gros oignons', 4, '']);
    expect(p('2 laitues')).toEqual(['Laitues', 2, '']);
    expect(p('Vin rouge')).toEqual(['Vin rouge', null, '']);
  });
  it('se relit à l’identique après modification', () => {
    for (const s of ['200 g de farine', '3 Œufs', "2 c. à soupe d'huile d'olive", '0,5 l de lait', "2 gousses d'ail", '1 pincée de sel', 'Poivre', '2 boîtes de thon']) {
      const i = parseIngredient(s)!;
      expect(parseIngredient(ingredientLine(i)), s).toEqual(i);
    }
  });
  it('reconnaît un même produit', () => {
    expect(productKey('Pommes de terre')).toBe(productKey('pomme de terre'));
    expect(productKey('Œufs')).toBe(productKey('oeuf'));
    expect(productKey('Lait')).not.toBe(productKey('Lait de coco'));
  });
  it('devine le rayon, en suivant d’abord les habitudes', () => {
    const d = emptyData(), a = (n: string) => aisleFor(d, n, AISLES).aisle;
    expect([a('Lardons'), a('Carottes'), a('Pâtes'), a('Pâte brisée'), a('Lait de coco'), a('Épinards surgelés'), a('Machin')]).toEqual(['Frais', 'Frais', 'Épicerie', 'Frais', 'Épicerie', 'Surgelés', 'Autres']);
    const split = [...AISLES, 'Fruits', 'Légumes'];
    expect(['Carottes', 'Bananes', 'Pommes de terre', 'Pommes'].map(n => aisleFor(d, n, split).aisle)).toEqual(['Légumes', 'Fruits', 'Légumes', 'Fruits']);
    d.shopping_items = [{ id: '1', household_id: 'h', name: 'Machins', aisle: 'Boissons', store: 'Leclerc', checked: true, archived: true, created_at: '1' }];
    expect(aisleFor(d, 'machin', AISLES)).toEqual({ aisle: 'Boissons', store: 'Leclerc' });
  });
});

const recipe = (d: Data, id: string, servings: number, text: string) => d.recipes.push({ id, household_id: 'h', name: id, servings, ingredients: text.split('\n').map(l => parseIngredient(l)!), steps: '', created_at: '1' });
const meal = (d: Data, id: string, recipe_id: string | null, servings: number, date = T, more: Partial<Meal> = {}) => { const m: Meal = { id, household_id: 'h', date, slot: 'soir', recipe_id, title: id, servings, listed: 0, done: false, created_at: '1', ...more }; d.meals.push(m); return m; };
const stock = (d: Data, id: string, name: string, qty: number | null, unit = '', more: Partial<StockItem> = {}) => d.stock_items.push({ id, household_id: 'h', name, qty, unit, place: 'frigo', expires: null, created_at: id, ...more });
const needs = (d: Data) => Object.fromEntries(shoppingNeeds(d, d.meals, T, AISLES).map(n => [n.name, [n.buy, n.qty, n.unit]]));
const run = (d: Data) => { const n = shoppingNeeds(d, d.meals, T, AISLES).filter(x => x.buy); return listOps('h', n, d.meals).reduce(applyOp, d); };
const list = (d: Data) => Object.fromEntries(d.shopping_items.map(i => [i.name, [i.qty, i.unit]]));

describe('liste de courses', () => {
  it('additionne les repas, à la bonne échelle et entre unités', () => {
    const d = emptyData();
    recipe(d, 'a', 4, '800 g de farine\n3 œufs\n50 cl de lait'); recipe(d, 'b', 2, '0,7 kg farine\n1 l de lait');
    meal(d, '1', 'a', 2); meal(d, '2', 'b', 2); meal(d, '3', null, 2);
    meal(d, 'passé', 'a', 4, '2026-12-22'); meal(d, 'fait', 'a', 4, T, { done: true });
    expect(needs(d)).toEqual({ Farine: [true, 1.1, 'kg'], 'Œufs': [true, 2, ''], Lait: [true, 1.25, 'l'] });
  });
  it('retire les réserves valables, signale celles sans quantité', () => {
    const d = emptyData();
    recipe(d, 'a', 2, '500 g de farine\n3 œufs\n20 cl de crème\n100 g de comté\nsel\n1 c. à soupe d’huile'); meal(d, '1', 'a', 2);
    stock(d, '1', 'farine', 0.2, 'kg'); stock(d, '2', 'Oeuf', 6); stock(d, '3', 'Crème', 20, 'cl', { expires: '2026-12-22' }); stock(d, '4', 'Comté', null);
    expect(needs(d)).toEqual({ Farine: [true, 300, 'g'], 'Œufs': [false, 3, ''], 'Crème': [true, 20, 'cl'], 'Comté': [false, 100, 'g'], Sel: [false, null, ''], Huile: [false, 1, 'c. à soupe'] });
  });
  it('ne compte jamais deux fois un repas, même après un changement de convives', () => {
    let d = emptyData();
    recipe(d, 'a', 2, '200 g de riz'); meal(d, '1', 'a', 2);
    d = run(d); expect(list(d)).toEqual({ Riz: [200, 'g'] });
    d = run(d); expect(list(d)).toEqual({ Riz: [200, 'g'] });
    d = applyOp(d, { table: 'meals', type: 'upsert', rows: [{ ...d.meals[0], servings: 3 }] });
    d = run(d); expect(list(d)).toEqual({ Riz: [300, 'g'] });
    expect(d.shopping_items).toHaveLength(1);
  });
  it('les réserves promises à un repas ne servent pas à un autre', () => {
    let d = emptyData();
    recipe(d, 'a', 2, '200 g de riz'); stock(d, '1', 'Riz', 200, 'g'); meal(d, '1', 'a', 2);
    d = run(d); expect(list(d)).toEqual({});
    meal(d, '2', 'a', 2, '2026-12-25');
    d = run(d); expect(list(d)).toEqual({ Riz: [200, 'g'] });
  });
  it('un article écrit à la main sans quantité n’est pas doublé', () => {
    const d = emptyData();
    recipe(d, 'a', 2, '200 g de riz'); meal(d, '1', 'a', 2);
    d.shopping_items = [{ id: '1', household_id: 'h', name: 'riz', aisle: 'Épicerie', store: 'Tous', checked: false, archived: false, created_at: '1' }];
    expect(needs(d).Riz[0]).toBe(false);
  });
});

describe('frigo', () => {
  it('cuisiner vide d’abord ce qui périme, et s’annule', () => {
    const d = emptyData();
    recipe(d, 'a', 2, '300 g de poulet\n2 œufs\nsel'); const m = meal(d, '1', 'a', 4);
    stock(d, '1', 'Poulet', 1, 'kg', { expires: '2026-12-30' }); stock(d, '2', 'Poulet', 250, 'g', { expires: '2026-12-24' }); stock(d, '3', 'Sel', null); stock(d, '4', 'Œufs', 3);
    const { ops, undo, used } = cookOps(d, m), after = ops.reduce(applyOp, d);
    expect(used).toBe(3);
    expect(after.stock_items.map(s => [s.name, s.qty])).toEqual([['Poulet', .65], ['Sel', null]]);
    expect(after.meals[0].done).toBe(true);
    const back = undo.reduce(applyOp, after);
    expect(back.meals[0].done).toBe(false);
    expect([...back.stock_items].sort((a, b) => a.id.localeCompare(b.id))).toEqual(d.stock_items);
  });
  it('classe les produits à finir', () => {
    const d = emptyData();
    stock(d, 'a', 'A', 1, '', { expires: '2026-12-26' }); stock(d, 'b', 'B', 1, '', { expires: '2026-12-22' }); stock(d, 'c', 'C', 1, '', { expires: '2026-12-27' });
    stock(d, 'd', 'D', 1, '', { expires: T, place: 'congelateur' }); stock(d, 'e', 'E', 1);
    expect(expiring(d.stock_items, T).map(s => s.name)).toEqual(['B', 'A']);
    expect(['2026-12-20', '2026-12-22', T, '2026-12-24', '2026-12-26', '2027-02-01'].map(x => expiryLabel(x, T))).toEqual(['Dépassé depuis 3 jours', 'Dépassé depuis hier', 'À finir aujourd’hui', 'À finir demain', 'Encore 3 jours', 'Jusqu’au 1 février 2027']);
  });
  it('semaines du lundi au dimanche, changement d’heure compris', () => {
    expect([weekOf('2026-12-23'), weekOf('2026-12-27'), weekOf('2026-12-28')]).toEqual(['2026-12-21', '2026-12-21', '2026-12-28']);
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
  });
});

describe('idées de repas', () => {
  const names = (d: Data, n = 2) => mealIdeas(d, BASE_RECIPES, n, T).map(i => i.recipe.name);
  it('rapproche les noms d’emballage, sans confondre les produits', () => {
    for (const [a, b] of [['Crème fraîche', 'Crème'], ['Lait demi-écrémé', 'Lait'], ['Blancs de poulet', 'Poulet'], ['Spaghettis', 'Pâtes'], ['Emmental râpé', 'Fromage râpé'], ['Steaks hachés', 'Viande hachée'], ['Pavés de saumon', 'Pavés de saumon'], ['Tomates cerises', 'Tomates'], ['Oignons rouges', 'Oignon']]) expect(usable(a, b), `${a} / ${b}`).toBe(true);
    for (const [a, b] of [['Lait de coco', 'Lait'], ['Pomme', 'Pommes de terre'], ['Pâte brisée', 'Pâtes'], ['Jus de citron', 'Citron'], ['Sauce tomate', 'Tomates'], ['Riz', 'Farine'], ['Haricots verts', 'Haricots rouges'], ['Glace au lait', 'Lait'], ['Fromage blanc', 'Fromage râpé'], ['Pâté de campagne', 'Pâtes']]) expect(usable(a, b), `${a} / ${b}`).toBe(false);
  });
  it('commence par ce qui périme et demande le moins d’achats', () => {
    const d = emptyData();
    stock(d, '1', 'Œufs', 6); stock(d, '2', 'Pâtes', 1, 'kg'); stock(d, '3', 'Lardons', 200, 'g', { expires: '2026-12-24' }); stock(d, '4', 'Parmesan', null);
    const [first] = mealIdeas(d, BASE_RECIPES, 2, T);
    expect([first.recipe.name, first.missing, first.saves.map(s => s.name)]).toEqual(['Pâtes carbonara', [], ['Lardons']]);
  });
  it('tient compte des quantités, des dates et des repas déjà prévus', () => {
    const d = emptyData();
    stock(d, '1', 'Farine', 1, 'kg'); stock(d, '2', 'Œufs', 1); stock(d, '3', 'Lait', 1, 'l'); stock(d, '4', 'Beurre', 250, 'g');
    const crepes = () => mealIdeas(d, BASE_RECIPES, 2, T).find(i => i.recipe.name === 'Crêpes');
    expect(crepes()!.missing.map(i => i.name)).toEqual(['Œufs']);
    d.stock_items[1].qty = 2; expect(crepes()!.missing).toEqual([]);
    d.stock_items[2].expires = '2026-12-22'; expect(crepes()!.missing.map(i => i.name)).toEqual(['Lait']);
    d.meals.push({ id: 'x', household_id: 'h', date: T, slot: 'soir', recipe_id: null, title: 'Crêpes', servings: 2, listed: 0, done: false, created_at: '1' });
    expect(crepes()).toBeUndefined();
  });
  it('préfère la recette du carnet à celle proposée, et se tait sans réserves', () => {
    const d = emptyData(); expect(names(d)).toEqual([]);
    stock(d, '1', 'Œufs', 12); recipe(d, 'Crêpes', 2, '3 œufs');
    expect(names(d).filter(n => n === 'Crêpes')).toHaveLength(1);
    expect(mealIdeas(d, BASE_RECIPES, 2, T).find(i => i.recipe.name === 'Crêpes')!.recipe.household_id).toBe('h');
  });
  it('toutes les recettes proposées sont lisibles', () => {
    for (const r of BASE_RECIPES) { expect(r.ingredients.length, r.name).toBeGreaterThan(3); for (const i of r.ingredients) expect(i.qty != null || /^(Sel|Poivre)$/.test(i.name), `${r.name} : ${i.name}`).toBe(true); }
    expect(new Set(BASE_RECIPES.map(r => r.name)).size).toBe(BASE_RECIPES.length);
  });
  it('la liste signale un produit proche au lieu de le racheter', () => {
    const d = emptyData(); recipe(d, 'a', 2, '20 cl de crème'); meal(d, '1', 'a', 2); stock(d, '1', 'Crème fraîche', null);
    expect(shoppingNeeds(d, d.meals, T, AISLES)[0]).toMatchObject({ buy: false, note: 'Crème fraîche en réserve, à vérifier' });
  });
});
