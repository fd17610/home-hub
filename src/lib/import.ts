import { monthOf } from './calc';
import type { Op } from './store';
import type { Data, Expense, Id, Month } from './types';

/** Fichier produit par apps-script/ExportBudget.gs */
export interface SheetExport {
  version: 1;
  members: { id: string; nom: string; salaire: number; couleur: string; actif: boolean }[];
  transactions: { id: string; date: string; categorie: string; description: string; montant: number; payePar: string; pourQui: string; type: string }[];
  remboursements: { id: string; date: string; debiteurNom: string; crediteurNom: string; montant: number; mois: number; annee: number; note: string }[];
  courses: { id: string; item: string; categorie: string; magasin: string; coche: boolean }[];
  suggestions: { item: string; categorie: string; magasin: string; nombreAchats: number }[];
  historique: { period: string; nom: string; salaire: number }[];
  settings: { categories?: string; courses_rayons?: string; courses_magasins?: string };
}

/** Identifiant stable : importer deux fois le même fichier ne crée pas de doublon. */
async function stableId(household: Id, key: string): Promise<Id> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(household + '|' + key)));
  h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80;
  const s = [...h.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const key = (s: string) => s.trim().toLowerCase();
const list = (s: string | undefined, fallback: string[]) => {
  const l = (s ?? '').split(',').map(x => x.trim()).filter(x => x && x !== 'Tous');
  return l.length ? l : fallback;
};

export async function planImport(x: SheetExport, d: Data, current: Month): Promise<{ ops: Op[]; skipped: string[]; counts: Record<string, number> }> {
  if (x?.version !== 1 || !Array.isArray(x.transactions) || !Array.isArray(x.members)) throw new Error('Ce fichier ne vient pas de l’export Apps Script.');
  const hh = d.households[0];
  const now = new Date().toISOString();
  const skipped: string[] = [];
  const id = (k: string) => stableId(hh.id, k);

  // Membres : on retrouve par le nom les profils déjà créés.
  const byOld = new Map<string, Id>(), byName = new Map(d.members.map(m => [key(m.name), m.id]));
  const members = [];
  for (const m of x.members) {
    let mid = byName.get(key(m.nom));
    if (!mid) {
      mid = await id('m:' + m.id);
      members.push({
        id: mid, household_id: hh.id, user_id: null, name: m.nom.trim(),
        color: /^#[0-9a-f]{6}$/i.test(m.couleur) ? m.couleur : '#2a78d6',
        left_month: m.actif ? null : current, created_at: now,
      });
      byName.set(key(m.nom), mid);
    }
    byOld.set(String(m.id), mid);
  }

  const expenses: Expense[] = [];
  for (const t of x.transactions) {
    const paid = byOld.get(String(t.payePar));
    const common = t.type === 'Commune';
    const target = byOld.get(String(t.pourQui)) ?? (t.type === 'Personnelle' ? paid : undefined);
    if (!isDate(t.date) || !(t.montant > 0) || !paid || (!common && !target)) {
      skipped.push(`${t.date} ${t.description || t.categorie} ${t.montant} €`); continue;
    }
    expenses.push({
      id: await id('t:' + t.id), household_id: hh.id, date: t.date, category: t.categorie || 'Autres', description: t.description,
      amount: Math.round(t.montant * 100) / 100, kind: common ? 'common' : 'personal',
      paid_by: paid, for_member: common ? null : target!, created_at: t.date + 'T12:00:00Z',
    });
  }

  const settlements = [];
  for (const r of x.remboursements ?? []) {
    const from = byName.get(key(r.debiteurNom)), to = byName.get(key(r.crediteurNom));
    if (!from || !to || from === to || !isDate(r.date) || !(r.montant > 0)) { skipped.push(`Remboursement ${r.date} ${r.montant} €`); continue; }
    settlements.push({
      id: await id('r:' + r.id), household_id: hh.id, from_member: from, to_member: to, month: monthOf(r.date), date: r.date,
      amount: Math.round(r.montant * 100) / 100, note: r.note ?? '', created_at: now,
    });
  }

  // Revenus : ceux des mois clôturés, puis le salaire actuel pour le mois en cours.
  const incomes = new Map<string, { household_id: Id; member_id: Id; month: Month; amount: number }>();
  const income = (member_id: Id, month: Month, amount: number) => {
    if (amount > 0) incomes.set(member_id + month, { household_id: hh.id, member_id, month, amount: Math.round(amount * 100) / 100 });
  };
  for (const h of x.historique ?? []) {
    const mid = byName.get(key(h.nom));
    if (mid && /^\d{4}-\d{2}$/.test(h.period)) income(mid, h.period + '-01', h.salaire);
  }
  for (const m of x.members) if (m.actif) income(byOld.get(String(m.id))!, current, m.salaire);
  const closed = new Set(d.closings.map(c => c.month));
  const known = new Set(d.incomes.map(i => i.member_id + i.month));
  const newIncomes = [...incomes.values()].filter(i => !closed.has(i.month) && !known.has(i.member_id + i.month));
  const open = expenses.filter(e => !closed.has(monthOf(e.date)));

  const items = [];
  for (const c of x.courses ?? []) if (c.item) items.push({
    id: await id('c:' + c.id), household_id: hh.id, name: c.item, aisle: c.categorie || 'Autres', store: c.magasin || 'Tous',
    checked: !!c.coche, archived: false, created_at: now,
  });
  // L'historique d'achats garde son poids dans les suggestions (5 occurrences suffisent à classer).
  for (const s of x.suggestions ?? []) for (let i = 0; i < Math.min(5, Math.max(0, s.nombreAchats)); i++) if (s.item) items.push({
    id: await id(`s:${key(s.item)}:${i}`), household_id: hh.id, name: s.item, aisle: s.categorie || 'Autres', store: s.magasin || 'Tous',
    checked: true, archived: true, created_at: now,
  });

  const household = {
    ...hh, categories: list(x.settings?.categories, hh.categories),
    aisles: list(x.settings?.courses_rayons, hh.aisles), stores: list(x.settings?.courses_magasins, hh.stores),
  };
  for (const e of open) if (!household.categories.includes(e.category)) household.categories = [...household.categories, e.category];

  const ops: Op[] = [{ table: 'households', type: 'upsert', rows: [household] }];
  const push = (op: Op) => { if (op.type === 'upsert' && op.rows.length) ops.push(op); };
  push({ table: 'members', type: 'upsert', rows: members });
  push({ table: 'incomes', type: 'upsert', rows: newIncomes });
  for (let i = 0; i < open.length; i += 500) push({ table: 'expenses', type: 'upsert', rows: open.slice(i, i + 500) });
  push({ table: 'settlements', type: 'upsert', rows: settlements });
  for (let i = 0; i < items.length; i += 500) push({ table: 'shopping_items', type: 'upsert', rows: items.slice(i, i + 500) });
  return { ops, skipped, counts: { membres: members.length, dépenses: open.length, remboursements: settlements.length, revenus: newIncomes.length, articles: items.filter(i => !i.archived).length } };
}
