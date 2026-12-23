import { useMemo, useState } from 'react';
import { Repeat, Search } from 'lucide-react';
import { monthOf, toCents } from '../lib/calc';
import { dayLabel, money } from '../lib/format';
import type { Expense } from '../lib/types';
import { useApp } from '../ui/app';
import { ExpenseSheet } from '../ui/ExpenseSheet';
import { RecurringList } from '../ui/RecurringSheets';
import { Empty, MonthPicker } from '../ui/kit';

export function ExpenseRow({ e, onClick, showDate }: { e: Expense; onClick: () => void; showDate?: boolean }) {
  const { state } = useApp();
  const name = (id: string | null) => (id ? state.data.members.find(m => m.id === id)?.name ?? '?' : 'le compte commun');
  const who = e.kind === 'common' ? `Commune, payée par ${name(e.paid_by)}`
    : e.paid_by === e.for_member ? `Individuelle, ${name(e.for_member)}` : `Pour ${name(e.for_member)}, avancée par ${name(e.paid_by)}`;
  return (
    <li>
      <button className="expense" onClick={onClick}>
        <span><b>{e.description || e.category}</b><small>{who}{showDate ? `, ${dayLabel(e.date)}` : e.description ? `, ${e.category.toLowerCase()}` : ''}</small></span>
        <b className="num">{money(toCents(e.amount))}</b>
      </button>
    </li>
  );
}

type Filter = 'all' | 'common' | string;
export function Expenses() {
  const { state, month, setMonth, addExpense } = useApp();
  const d = state.data;
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [edit, setEdit] = useState<Expense | null>(null);
  const [monthly, setMonthly] = useState(false);
  const rows = useMemo(() => {
    const k = q.trim().toLowerCase();
    // Une recherche porte sur tous les mois ; sans recherche, on reste sur le mois affiché.
    return d.expenses
      .filter(e => (k ? (e.description + ' ' + e.category).toLowerCase().includes(k) : monthOf(e.date) === month))
      .filter(e => filter === 'all' || (filter === 'common' ? e.kind === 'common' : e.kind === 'personal' && e.for_member === filter))
      .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)).slice(0, 300);
  }, [d.expenses, q, filter, month]);
  const days = Map.groupBy ? [...Map.groupBy(rows, e => e.date)] : [...rows.reduce((m, e) => m.set(e.date, [...(m.get(e.date) ?? []), e]), new Map<string, Expense[]>())];
  const total = rows.reduce((s, e) => s + toCents(e.amount), 0);
  return (
    <div className="page">
      <header className="page-head"><h1>Dépenses</h1><MonthPicker month={month} onChange={setMonth} /></header>
      <label className="search"><Search size={18} /><span className="sr">Rechercher</span><input type="search" placeholder="Rechercher dans tous les mois" value={q} onChange={e => setQ(e.target.value)} /></label>
      <button className="link" onClick={() => setMonthly(true)}><Repeat size={16} />Dépenses récurrentes{d.recurring.length ? ` (${d.recurring.length})` : ''}</button>
      <div className="chips" role="group" aria-label="Filtrer">
        {[{ v: 'all', l: 'Toutes' }, { v: 'common', l: 'Communes' }, ...d.members.map(m => ({ v: m.id, l: m.name }))].map(f => (
          <button key={f.v} className={'chip' + (filter === f.v ? ' on' : '')} aria-pressed={filter === f.v} onClick={() => setFilter(f.v)}>{f.l}</button>
        ))}
      </div>
      {rows.length > 0 && <p className="muted total-line">{rows.length} {rows.length > 1 ? 'dépenses' : 'dépense'}, <b>{money(total)}</b></p>}
      {days.map(([day, es]) => (
        <section key={day} className="day"><h2>{dayLabel(day)}{q ? ` ${day.slice(0, 4)}` : ''}</h2>
          <ul className="list">{es.map(e => <ExpenseRow key={e.id} e={e} onClick={() => setEdit(e)} />)}</ul></section>
      ))}
      {!rows.length && <Empty title={q ? 'Aucune dépense ne correspond' : 'Aucune dépense ce mois-ci'}>{!q && <button className="btn primary" onClick={() => addExpense()}>Ajouter une dépense</button>}</Empty>}
      {monthly && <RecurringList onClose={() => setMonthly(false)} />}
      {edit && <ExpenseSheet expense={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
