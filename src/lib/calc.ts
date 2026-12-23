import type { Data, Expense, Id, Member, Month } from './types';

// Tous les calculs se font en centimes entiers : aucun arrondi ne se perd.
export const toCents = (euros: number) => Math.round(euros * 100);

export const monthOf = (date: string): Month => date.slice(0, 7) + '-01';
export function addMonths(m: Month, n: number): Month {
  const [y, mo] = m.split('-').map(Number);
  const i = y * 12 + (mo - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`;
}
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Valeur en vigueur au mois m : la dernière saisie jusque-là, sinon la première connue. */
export function effective<T extends { month: Month; amount: number }>(rows: T[], m: Month): number | null {
  let last: T | null = null, first: T | null = null;
  for (const r of rows) {
    if (r.month <= m && (!last || r.month > last.month)) last = r;
    if (!first || r.month < first.month) first = r;
  }
  return (last ?? first)?.amount ?? null;
}

export const activeMembers = (d: Data, m: Month): Member[] =>
  d.members.filter(x => !x.left_month || x.left_month > m)
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));

export const incomeOf = (d: Data, id: Id, m: Month) => effective(d.incomes.filter(i => i.member_id === id), m);
export const targetOf = (d: Data, m: Month) => effective(d.budgets, m) ?? 0;

/** Poids de chacun : son revenu du mois, ou parts égales si aucun revenu n'est connu. */
export function weights(d: Data, m: Month): { member: Member; weight: number; ratio: number }[] {
  const ms = activeMembers(d, m);
  const raw = ms.map(x => toCents(incomeOf(d, x.id, m) ?? 0));
  const total = raw.reduce((a, b) => a + b, 0);
  return ms.map((member, i) => {
    const weight = total ? raw[i] : 1;
    return { member, weight, ratio: weight / (total || ms.length) };
  });
}

/** Répartit au centime près : les centimes restants vont aux plus grands restes. */
export function split(cents: number, w: { member: { id: Id }; weight: number }[]): Map<Id, number> {
  const tot = w.reduce((s, x) => s + BigInt(x.weight), 0n);
  if (!w.length || !tot) return new Map();
  const parts = w.map(x => {
    const p = BigInt(cents) * BigInt(x.weight);
    return { id: x.member.id, base: Number(p / tot), rest: p % tot };
  });
  let left = cents - parts.reduce((s, p) => s + p.base, 0);
  parts.sort((a, b) => (a.rest === b.rest ? (a.id < b.id ? -1 : 1) : a.rest > b.rest ? -1 : 1));
  return new Map(parts.map(p => [p.id, p.base + (left-- > 0 ? 1 : 0)]));
}

export interface Line {
  member: Member; income: number | null; ratio: number;
  /** Dépenses communes payées de sa poche */ paidCommon: number;
  /** Sa part de ces dépenses */ share: number;
  /** Payé pour un autre membre */ advanced: number;
  /** Payé par un autre membre pour lui */ received: number;
  settledOut: number; settledIn: number;
  /** Positif : on lui doit. Négatif : il doit. */ balance: number;
  /** Ses dépenses individuelles, quel que soit le payeur */ personal: number;
  /** Compte commun */ quota: number; jointPersonal: number; deposited: number; toDeposit: number;
}
export interface Debt { from: Member; to: Member; cents: number }
export interface MonthResult {
  month: Month; expenses: Expense[]; lines: Line[]; debts: Debt[];
  total: number; common: number; personal: number;
  target: number; deposited: number; spentFromJoint: number;
}

export function computeMonth(d: Data, m: Month): MonthResult {
  const expenses = d.expenses.filter(e => monthOf(e.date) === m);
  const settlements = d.settlements.filter(s => s.month === m);
  const deposits = d.deposits.filter(s => s.month === m);
  const w = weights(d, m);
  const sum = <T extends { amount: number }>(rows: T[], f: (r: T) => boolean = () => true) =>
    rows.reduce((s, r) => s + (f(r) ? toCents(r.amount) : 0), 0);

  const commonByMembers = sum(expenses, e => e.kind === 'common' && e.paid_by !== null);
  const target = toCents(targetOf(d, m));
  const shares = split(commonByMembers, w);
  const quotas = split(target, w);

  // Un membre parti peut encore apparaître s'il a des opérations ce mois-là.
  const ids = new Set(w.map(x => x.member.id));
  for (const e of expenses) { if (e.paid_by) ids.add(e.paid_by); if (e.for_member) ids.add(e.for_member); }
  for (const s of settlements) { ids.add(s.from_member); ids.add(s.to_member); }
  const ratio = new Map(w.map(x => [x.member.id, x.ratio]));

  const lines = d.members.filter(x => ids.has(x.id))
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
    .map((member): Line => {
      const id = member.id;
      const paidCommon = sum(expenses, e => e.kind === 'common' && e.paid_by === id);
      const share = shares.get(id) ?? 0;
      const advanced = sum(expenses, e => e.kind === 'personal' && e.paid_by === id && e.for_member !== id);
      const received = sum(expenses, e => e.kind === 'personal' && e.for_member === id && e.paid_by !== null && e.paid_by !== id);
      const settledOut = sum(settlements, s => s.from_member === id);
      const settledIn = sum(settlements, s => s.to_member === id);
      const quota = quotas.get(id) ?? 0;
      const jointPersonal = sum(expenses, e => e.kind === 'personal' && e.paid_by === null && e.for_member === id);
      const deposited = sum(deposits, x => x.member_id === id);
      return {
        member, income: incomeOf(d, id, m), ratio: ratio.get(id) ?? 0,
        paidCommon, share, advanced, received, settledOut, settledIn,
        balance: paidCommon - share + advanced - received + settledOut - settledIn,
        personal: sum(expenses, e => e.kind === 'personal' && e.for_member === id),
        quota, jointPersonal, deposited, toDeposit: quota + jointPersonal - deposited,
      };
    });

  return {
    month: m, expenses, lines, debts: simplify(lines),
    total: sum(expenses), common: sum(expenses, e => e.kind === 'common'),
    personal: sum(expenses, e => e.kind === 'personal'),
    target, deposited: sum(deposits), spentFromJoint: sum(expenses, e => e.paid_by === null),
  };
}

/** Qui doit combien à qui, avec le moins de virements possible. */
export function simplify(lines: Pick<Line, 'member' | 'balance'>[]): Debt[] {
  const cred = lines.filter(l => l.balance > 0).map(l => ({ m: l.member, c: l.balance })).sort((a, b) => b.c - a.c);
  const deb = lines.filter(l => l.balance < 0).map(l => ({ m: l.member, c: -l.balance })).sort((a, b) => b.c - a.c);
  const out: Debt[] = [];
  let i = 0, j = 0;
  while (i < cred.length && j < deb.length) {
    const c = Math.min(cred[i].c, deb[j].c);
    out.push({ from: deb[j].m, to: cred[i].m, cents: c });
    if (!(cred[i].c -= c)) i++;
    if (!(deb[j].c -= c)) j++;
  }
  return out;
}

export function byCategory(expenses: Expense[]): { category: string; cents: number }[] {
  const map = new Map<string, number>();
  for (const e of expenses) map.set(e.category, (map.get(e.category) ?? 0) + toCents(e.amount));
  return [...map].map(([category, cents]) => ({ category, cents })).sort((a, b) => b.cents - a.cents);
}

/** Mois qui contiennent au moins une opération, du plus récent au plus ancien. */
export function monthsWithData(d: Data): Month[] {
  const s = new Set<Month>();
  d.expenses.forEach(e => s.add(monthOf(e.date)));
  d.deposits.forEach(e => s.add(e.month));
  d.settlements.forEach(e => s.add(e.month));
  d.closings.forEach(e => s.add(e.month));
  return [...s].sort().reverse();
}

export function suggestions(d: Data, query: string): { name: string; aisle: string; store: string }[] {
  const norm = (s: string) => s.trim().toLowerCase();
  const pending = new Set(d.shopping_items.filter(i => !i.archived && !i.checked).map(i => norm(i.name)));
  const q = norm(query);
  const map = new Map<string, { name: string; aisle: string; store: string; n: number; at: string }>();
  for (const i of d.shopping_items) {
    const k = norm(i.name);
    if (pending.has(k) || (q && !k.includes(q))) continue;
    const cur = map.get(k);
    if (!cur) map.set(k, { name: i.name, aisle: i.aisle, store: i.store, n: 1, at: i.created_at });
    else {
      cur.n++;
      if (i.created_at > cur.at) Object.assign(cur, { name: i.name, aisle: i.aisle, store: i.store, at: i.created_at });
    }
  }
  return [...map.values()].sort((a, b) =>
    (q ? Number(norm(b.name).startsWith(q)) - Number(norm(a.name).startsWith(q)) : 0) || b.n - a.n || b.at.localeCompare(a.at)
  ).slice(0, 6);
}
