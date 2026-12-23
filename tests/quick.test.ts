import { expect, it } from 'vitest';
import { guessCategory, looksLikeExpense, parseQuick, toItems } from '../src/lib/quick';
import { emptyData, type Expense, type Member } from '../src/lib/types';

const d = emptyData();
const mem = (id: string, name: string): Member => ({ id, household_id: 'h', user_id: null, name, color: '#000000', left_month: null, created_at: id });
d.households = [{ id: 'h', name: 'F', invite_code: '', aisles: [], stores: [], joint_account: true, categories: ['Alimentation', 'Transport', 'Logement', 'Santé', 'Loisirs', 'Autres'] }];
d.members = [mem('flo', 'Florian'), mem('chl', 'Chloé')];
const past = (description: string, category: string): Expense => ({ id: description, household_id: 'h', date: '2026-10-01', category, description, amount: 1, kind: 'common', paid_by: 'flo', for_member: null, created_at: '' });
d.expenses = [past('Numa', 'Alimentation'), past('boat régul', 'Loisirs')];
const q = (s: string) => parseQuick(s, d, d.members[0], '2026-12-23'); // un mercredi
const brief = (s: string) => { const x = q(s); return x && [x.description, x.amount, x.kind === 'common' ? 'commun' : x.for_member, x.paid_by, x.date.slice(5)]; };

it.each<[string, unknown[] | null]>([
  ['leclerc 42,50', ['Leclerc', 42.5, 'commun', 'flo', '12-23']],
  ['42.5 leclerc', ['Leclerc', 42.5, 'commun', 'flo', '12-23']],
  ['23 euros chez Leclerc', ['Leclerc', 23, 'commun', 'flo', '12-23']],
  ['Leclerc 42 euros 50', ['Leclerc', 42.5, 'commun', 'flo', '12-23']],
  ['pain 1€20', ['Pain', 1.2, 'commun', 'flo', '12-23']],
  ['resto 30 pour chloé', ['Resto', 30, 'chl', 'flo', '12-23']],
  ['resto 30 pour Chloe', ['Resto', 30, 'chl', 'flo', '12-23']],
  ['pour chloé resto 30€', ['Resto', 30, 'chl', 'flo', '12-23']],
  ['baskets 80 pour moi', ['Baskets', 80, 'flo', 'flo', '12-23']],
  ['coiffeur 25 perso', ['Coiffeur', 25, 'flo', 'flo', '12-23']],
  ['loyer 1 200 compte commun', ['Loyer', 1200, 'commun', null, '12-23']],
  ['loyer 1000 payé par chloé', ['Loyer', 1000, 'commun', 'chl', '12-23']],
  ['billets 90 pour moi par chloé', ['Billets', 90, 'flo', 'chl', '12-23']],
  ['essence 60 hier', ['Essence', 60, 'commun', 'flo', '12-22']],
  ['essence 60 avant-hier', ['Essence', 60, 'commun', 'flo', '12-21']],
  ['resto samedi 45', ['Resto', 45, 'commun', 'flo', '12-19']],
  ['edf 80 le 12', ['Edf', 80, 'commun', 'flo', '12-12']],
  ['edf 80 le 28', ['Edf', 80, 'commun', 'flo', '11-28']],
  ['12/11 veto 148,76', ['Veto', 148.76, 'commun', 'flo', '11-12']],
  ['3x courses 72,60', ['3x courses', 72.6, 'commun', 'flo', '12-23']],
  ['2 pizzas 24', ['2 pizzas', 24, 'commun', 'flo', '12-23']],
  ['lait 6x1L 7,20', ['Lait 6x1L', 7.2, 'commun', 'flo', '12-23']],
  ['cadeau pour papa 35', ['Cadeau pour papa', 35, 'commun', 'flo', '12-23']],
  ['42,50', ['', 42.5, 'commun', 'flo', '12-23']],
  ['rien', null], ['0', null], ['', null], ['rdv 18h', null], ['31/02 resto 10', null],
])('lit « %s »', (s, want) => { expect(brief(s)).toEqual(want); });

it('reprend la date de l’année précédente si elle serait future', () => { expect(q('resto 20 le 28/12')!.date).toBe('2025-12-28'); });
it('devine la catégorie', () => {
  expect(guessCategory(d, 'numa')).toBe('Alimentation');
  expect(guessCategory(d, 'boat retour')).toBe('Loisirs'); // même mot que dans l’historique
  expect(guessCategory(d, 'Essence')).toBe('Transport');
  expect(guessCategory(d, 'truc')).toBe('Autres');
  expect(guessCategory(d, '')).toBe('Autres');
});
it('dans le fil, distingue une dépense d’une phrase', () => {
  const is = (s: string) => looksLikeExpense(s, q(s));
  for (const s of ['leclerc 42,50', 'resto 30 pour chloé', '12,50', 'courses du samedi 80']) expect(is(s), s).toBe(true);
  for (const s of ['on se voit à 18h', 'on mange à 20', 'tu as payé 40 ?', '42,50 c’est cher !', 'je rentre vers 19', '20', 'ok']) expect(is(s), s).toBe(false);
});
it('tire des articles d’un message', () => {
  expect(toItems('Il manque du lait et des œufs')).toEqual(['Lait', 'Œufs']);
  expect(toItems('acheter pain, beurre et de l’huile stp')).toEqual(['Pain', 'Beurre', 'Huile']);
  expect(toItems('Tu peux prendre des pâtes ?')).toEqual(['Pâtes']);
  expect(toItems('Papier toilette')).toEqual(['Papier toilette']);
  expect(toItems('lessive')).toEqual(['Lessive']);
});
