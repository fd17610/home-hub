import { useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { activeMembers, addMonths, computeMonth, incomeOf, split, targetOf, toCents, today, type Debt, type Line } from '../lib/calc';
import { amountInput, dayLabel, money, monthLabel, parseAmount, percent } from '../lib/format';
import type { Op } from '../lib/store';
import type { Month } from '../lib/types';
import { useApp } from './app';
import { Dot, Field, Sheet } from './kit';

/** Montant mensuel du compte commun et revenus : les deux entrées du calcul. */
export function BudgetSheet({ month, onClose }: { month: Month; onClose: () => void }) {
  const { state, store, household, toast } = useApp();
  const d = state.data;
  const members = activeMembers(d, month);
  const [target, setTarget] = useState(() => { const t = targetOf(d, month); return t ? amountInput(t) : ''; });
  const [inc, setInc] = useState<Record<string, string>>(() => Object.fromEntries(members.map(m => { const v = incomeOf(d, m.id, month); return [m.id, v === null ? '' : amountInput(v)]; })));
  const [error, setError] = useState<string | null>(null);

  const vals = members.map(m => ({ member: m, v: inc[m.id]?.trim() ? parseAmount(inc[m.id]) : 0 }));
  const t = target.trim() ? parseAmount(target) : 0;
  const total = vals.reduce((s, x) => s + toCents(x.v ?? 0), 0);
  const w = vals.map(x => ({ member: x.member, weight: total ? toCents(x.v ?? 0) : 1 }));
  const parts = split(toCents(t ?? 0), w);
  const past = [1, 2, 3].map(n => computeMonth(d, addMonths(month, -n)).common).filter(Boolean);
  const avg = past.length ? Math.round(past.reduce((a, b) => a + b, 0) / past.length / 1000) * 10 : 0;

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (t === null || vals.some(x => x.v === null)) { setError('Vérifiez les montants : chiffres uniquement, par exemple 1850 ou 1850,50.'); return; }
    const ops: Op[] = [];
    if (t !== targetOf(d, month)) ops.push({ table: 'budgets', type: 'upsert', rows: [{ household_id: household.id, month, amount: t }] });
    const rows = vals.filter(x => inc[x.member.id].trim() && x.v !== incomeOf(d, x.member.id, month)).map(x => ({ household_id: household.id, member_id: x.member.id, month, amount: x.v! }));
    if (rows.length) ops.push({ table: 'incomes', type: 'upsert', rows });
    if (ops.length) { store.mutate(...ops); toast('Répartition mise à jour'); }
    onClose();
  };

  return (
    <Sheet title={`${household.joint_account ? 'Répartition' : 'Revenus'}, ${monthLabel(month).toLowerCase()}`} onClose={onClose} footer={<button form="f-budget" className="btn primary grow">Enregistrer</button>}>
      <form id="f-budget" className="form" onSubmit={save}>
        {household.joint_account && <Field label="Total à verser sur le compte commun" hint={avg ? `Vos dépenses communes récentes : ${money(avg * 100)} par mois en moyenne.` : 'Loyer, courses, factures : tout ce que ce compte doit couvrir.'}>
          <input inputMode="decimal" value={target} placeholder="0" onChange={e => setTarget(e.target.value)} />
        </Field>}
        {members.map((m, i) => (
          <Field key={m.id} label={`Revenu ${m.name}`} hint={<><Dot m={m} />{percent(w[i].weight / (total || members.length))} {household.joint_account ? `du total, soit ${money(parts.get(m.id) ?? 0)} à verser` : 'des dépenses communes'}</>}>
            <input inputMode="decimal" value={inc[m.id]} placeholder="0" onChange={e => setInc({ ...inc, [m.id]: e.target.value })} />
          </Field>
        ))}
        <p className="note">Ces montants s’appliquent à partir de {monthLabel(month).toLowerCase()} et jusqu’à la prochaine modification. Les mois précédents ne changent pas.</p>
        {error && <p className="field-error" role="alert">{error}</p>}
      </form>
    </Sheet>
  );
}

export function DepositSheet({ line, month, onClose }: { line: Line; month: Month; onClose: () => void }) {
  const { state, store, household, toast } = useApp();
  const [amount, setAmount] = useState(line.toDeposit > 0 ? amountInput(line.toDeposit / 100) : '');
  const [date, setDate] = useState(today());
  const [error, setError] = useState<string | null>(null);
  const done = state.data.deposits.filter(x => x.month === month && x.member_id === line.member.id).sort((a, b) => a.date.localeCompare(b.date));
  const save = (e: FormEvent) => {
    e.preventDefault();
    const v = parseAmount(amount);
    if (!v) { setError('Saisissez le montant viré.'); return; }
    store.mutate({ table: 'deposits', type: 'upsert', rows: [{ id: crypto.randomUUID(), household_id: household.id, member_id: line.member.id, month, date, amount: v, created_at: new Date().toISOString() }] });
    toast('Versement enregistré'); onClose();
  };
  return (
    <Sheet title={`Versement ${line.member.name}`} onClose={onClose} footer={<button form="f-dep" className="btn primary grow">Enregistrer le versement</button>}>
      <form id="f-dep" className="form" onSubmit={save}>
        <div className="two">
          <Field label="Montant viré" error={error}><input inputMode="decimal" value={amount} onChange={e => { setAmount(e.target.value); setError(null); }} /></Field>
          <Field label="Date"><input type="date" required value={date} onChange={e => setDate(e.target.value)} /></Field>
        </div>
        <p className="note">Le virement se fait dans votre banque. L’application en garde seulement la trace.</p>
        {done.length > 0 && <ul className="list">{done.map(x => (
          <li key={x.id} className="line"><span>{dayLabel(x.date)}</span><b>{money(toCents(x.amount))}</b>
            <button type="button" className="icon-btn" aria-label="Supprimer ce versement" onClick={() => store.mutate({ table: 'deposits', type: 'delete', match: { id: x.id } })}><Trash2 size={18} /></button></li>
        ))}</ul>}
      </form>
    </Sheet>
  );
}

export function SettleSheet({ debt, month, date: d0, onClose }: { debt: Debt; month: Month; date: string; onClose: () => void }) {
  const { store, household, toast } = useApp();
  const [amount, setAmount] = useState(amountInput(debt.cents / 100));
  const [date, setDate] = useState(d0);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = (e: FormEvent) => {
    e.preventDefault();
    const v = parseAmount(amount);
    if (!v) { setError('Saisissez le montant remboursé.'); return; }
    store.mutate({ table: 'settlements', type: 'upsert', rows: [{ id: crypto.randomUUID(), household_id: household.id, from_member: debt.from.id, to_member: debt.to.id, month, date, amount: v, note: note.trim(), created_at: new Date().toISOString() }] });
    toast('Remboursement enregistré'); onClose();
  };
  return (
    <Sheet title={`${debt.from.name} rembourse ${debt.to.name}`} onClose={onClose} footer={<button form="f-settle" className="btn primary grow">Enregistrer le remboursement</button>}>
      <form id="f-settle" className="form" onSubmit={save}>
        <div className="two">
          <Field label="Montant" error={error}><input inputMode="decimal" value={amount} onChange={e => { setAmount(e.target.value); setError(null); }} /></Field>
          <Field label="Date"><input type="date" required value={date} onChange={e => setDate(e.target.value)} /></Field>
        </div>
        <Field label="Note (facultatif)"><input value={note} maxLength={120} placeholder="Virement, espèces" onChange={e => setNote(e.target.value)} /></Field>
        <p className="note">Ce remboursement solde {monthLabel(month).toLowerCase()}, même s’il est fait plus tard.</p>
      </form>
    </Sheet>
  );
}
