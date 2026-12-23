import { describe, expect, it } from 'vitest';
import { addMonths, computeMonth, split, suggestions, toCents } from '../src/lib/calc';
import { cardError, guessFormat, validEan } from '../src/lib/cards';
import { demoData } from '../src/lib/demo';
import { parseAmount } from '../src/lib/format';
import { applyOp } from '../src/lib/store';
import { planImport, type SheetExport } from '../src/lib/import';
import { emptyData, type Data, type Expense } from '../src/lib/types';

const hh = 'h', M = '2026-05-01';
const base = (a = 3000, b = 2000): Data => ({
  ...emptyData(),
  households: [{ id: hh, name: 'x', invite_code: '', categories: ['Autres'], aisles: ['Autres'], stores: [], joint_account: true }],
  members: ['a', 'b'].map((id, i) => ({ id, household_id: hh, user_id: null, name: id.toUpperCase(), color: '#000000', left_month: null, created_at: String(i) })),
  incomes: [{ household_id: hh, member_id: 'a', month: M, amount: a }, { household_id: hh, member_id: 'b', month: M, amount: b }],
});
let n = 0;
const exp = (amount: number, paid_by: string | null, for_member: string | null = null, date = '2026-05-10'): Expense =>
  ({ id: 'e' + n++, household_id: hh, date, category: 'Autres', description: '', amount, kind: for_member ? 'personal' : 'common', paid_by, for_member, created_at: '' });
const bal = (d: Data, m = M) => Object.fromEntries(computeMonth(d, m).lines.map(l => [l.member.id, l.balance]));

describe('répartition', () => {
  it('suit les revenus : 60/40', () => {
    const d = { ...base(), expenses: [exp(100, 'a')] };
    expect(bal(d)).toEqual({ a: 4000, b: -4000 });
    expect(computeMonth(d, M).debts.map(x => [x.from.id, x.to.id, x.cents])).toEqual([['b', 'a', 4000]]);
  });
  it('ne perd aucun centime', () => {
    const w = ['a', 'b', 'c'].map(id => ({ member: { id }, weight: 1 }));
    expect([...split(100, w).values()].sort()).toEqual([33, 33, 34]);
    for (let i = 0; i < 500; i++) {
      const c = Math.floor(Math.random() * 1e6), ww = w.map(x => ({ ...x, weight: Math.floor(Math.random() * 500000) + 1 }));
      expect([...split(c, ww).values()].reduce((a, b) => a + b)).toBe(c);
    }
  });
  it('un achat pour soi ne change pas ce que l’on doit (erreur de l’ancienne version)', () => {
    const d = { ...base(2000, 2000), expenses: [exp(100, 'b'), exp(50, 'a', 'a')] };
    expect(bal(d)).toEqual({ a: -5000, b: 5000 });
  });
  it('une avance se rembourse en entier', () => {
    expect(bal({ ...base(), expenses: [exp(30, 'a', 'b')] })).toEqual({ a: 3000, b: -3000 });
  });
  it('un changement de revenu ne touche pas les mois précédents', () => {
    const d = { ...base(), expenses: [exp(100, 'a'), exp(100, 'a', null, '2026-06-02')] };
    d.incomes = [...d.incomes, { household_id: hh, member_id: 'b', month: '2026-06-01', amount: 3000 }];
    expect(bal(d).b).toBe(-4000);
    expect(bal(d, '2026-06-01').b).toBe(-5000);
    expect(bal(d, '2026-09-01')).toEqual({ a: 0, b: 0 });
  });
  it('un remboursement fait le mois suivant solde le bon mois', () => {
    const d = { ...base(), expenses: [exp(100, 'a')] };
    d.settlements = [{ id: 's', household_id: hh, from_member: 'b', to_member: 'a', month: M, date: '2026-06-03', amount: 40, note: '', created_at: '' }];
    expect(computeMonth(d, M).debts).toEqual([]);
    expect(computeMonth(d, '2026-06-01').debts).toEqual([]);
  });
  it('compte commun : quote-part, achats individuels et versements', () => {
    const d = { ...base(), budgets: [{ household_id: hh, month: M, amount: 2000 }], expenses: [exp(500, null), exp(25, null, 'b')] };
    d.deposits = [{ id: 'd', household_id: hh, member_id: 'a', month: M, date: M, amount: 1200, created_at: '' }];
    const r = computeMonth(d, M);
    expect(r.lines.map(l => l.toDeposit)).toEqual([0, 82500]);
    expect(r.debts).toEqual([]);
    expect(r.spentFromJoint).toBe(52500);
  });
  it('le total des soldes est toujours nul', () => {
    const d = base(2731.4, 1899.99);
    const who = ['a', 'b'];
    for (let i = 0; i < 300; i++) d.expenses.push(exp(Math.ceil(Math.random() * 9999) / 100, who[i % 2], i % 3 ? null : who[(i >> 1) % 2]));
    expect(Object.values(bal(d)).reduce((a, b) => a + b)).toBe(0);
  });
  it('mois : passage d’année', () => { expect(addMonths('2026-01-01', -1)).toBe('2025-12-01'); expect(addMonths('2026-12-01', 1)).toBe('2027-01-01'); });
});

describe('saisie', () => {
  it('lit les montants à la française', () => {
    expect(['12,50', '12.5', '1 200 €', '0', 'abc', '1,234', '-5', ''].map(parseAmount)).toEqual([12.5, 12.5, 1200, 0, null, null, null, null]);
    expect(toCents(1.005 * 100)).toBe(10050);
  });
  it('reconnaît les EAN', () => {
    expect(validEan('4006381333931')).toBe(true); expect(validEan('4006381333932')).toBe(false); expect(validEan('96385074')).toBe(true);
    expect(guessFormat('4006381333931')).toBe('EAN13'); expect(guessFormat('123')).toBe('CODE128');
    expect(cardError('4006381333932', 'EAN13')).toBeTruthy();
  });
  it('les cartes de démonstration sont valides', () => { for (const c of demoData().loyalty_cards) expect(cardError(c.number, c.format)).toBeNull(); });
  it('ne suggère pas ce qui est déjà sur la liste', () => {
    const s = suggestions(demoData(), '').map(x => x.name);
    expect(s[0]).toBe('Beurre'); expect(s).not.toContain('Comté');
  });
});

describe('import Google Sheets', () => {
  const file: SheetExport = {
    version: 1,
    members: [{ id: 'M1', nom: 'A', salaire: 3100, couleur: '#e91e8c', actif: true }, { id: 'M2', nom: 'Zoé', salaire: 2000, couleur: '', actif: true }],
    transactions: [
      { id: 'T1', date: '2026-04-02', categorie: 'Alimentation', description: '', montant: 180, payePar: 'M1', pourQui: 'TOUS', type: 'Commune' },
      { id: 'T2', date: '2026-04-03', categorie: 'Loisirs', description: '', montant: 30, payePar: 'M2', pourQui: 'M1', type: 'Avance' },
      { id: 'T3', date: '2026-04-03', categorie: 'Loisirs', description: '', montant: 30, payePar: 'XX', pourQui: 'M1', type: 'Avance' },
    ],
    remboursements: [{ id: 'R1', date: '2026-04-28', debiteurNom: 'Zoé', crediteurNom: 'A', montant: 10, mois: 4, annee: 2026, note: '' }],
    courses: [{ id: 'C1', item: 'Lait', categorie: 'Frais', magasin: 'Carrefour', coche: false }],
    suggestions: [{ item: 'Riz', categorie: 'Épicerie', magasin: 'Leclerc', nombreAchats: 12 }],
    historique: [{ period: '2026-04', nom: 'A', salaire: 2900 }], settings: { courses_magasins: 'Tous,Carrefour,Leclerc' },
  };
  it('reprend tout, signale les lignes orphelines, et peut être relancé sans doublon', async () => {
    const d0 = base();
    const p = await planImport(file, d0, M);
    expect(p.skipped).toHaveLength(1);
    const run = (d: Data, ops: typeof p.ops) => ops.reduce(applyOp, d);
    const d1 = run(d0, p.ops);
    expect(d1.members).toHaveLength(3);
    expect(d1.expenses.map(e => [e.kind, e.paid_by === 'a', e.for_member])).toEqual([['common', true, null], ['personal', false, 'a']]);
    expect(d1.incomes.find(i => i.member_id === 'a' && i.month === '2026-04-01')?.amount).toBe(2900);
    expect(d1.households[0].stores).toEqual(['Carrefour', 'Leclerc']);
    const d2 = run(d1, (await planImport(file, d1, M)).ops);
    for (const t of ['members', 'expenses', 'settlements', 'shopping_items', 'incomes'] as const) expect(d2[t].length, t).toBe(d1[t].length);
  });
  it('refuse un autre fichier', async () => { await expect(planImport({} as SheetExport, base(), M)).rejects.toThrow(); });
});
