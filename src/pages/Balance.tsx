import { useMemo, useState } from 'react';
import { Lock, LockOpen, Trash2 } from 'lucide-react';
import { computeMonth, incomeOf, monthsWithData, activeMembers, targetOf, toCents, today, monthOf } from '../lib/calc';
import { dayLabel, money, monthLabel, percent } from '../lib/format';
import { useApp } from '../ui/app';
import { SettleSheet } from '../ui/MoneySheets';
import { Dot, MonthPicker } from '../ui/kit';

export function Balance() {
  const { state, store, household, month, setMonth, toast } = useApp();
  const d = state.data;
  const r = useMemo(() => computeMonth(d, month), [d, month]);
  const history = useMemo(() => monthsWithData(d).map(m => computeMonth(d, m)), [d]);
  const [settle, setSettle] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const closed = d.closings.find(c => c.month === month);
  const paid = d.settlements.filter(s => s.month === month);
  const name = (id: string) => d.members.find(m => m.id === id)?.name ?? '?';

  const close = () => {
    // On fige les revenus et le montant du mois pour qu'une modification ultérieure n'y touche pas.
    const incomes = activeMembers(d, month).flatMap(m => { const a = incomeOf(d, m.id, month); return a === null ? [] : [{ household_id: household.id, member_id: m.id, month, amount: a }]; });
    const t = targetOf(d, month);
    if (incomes.length) store.mutate({ table: 'incomes', type: 'upsert', rows: incomes });
    store.mutate({ table: 'budgets', type: 'upsert', rows: [{ household_id: household.id, month, amount: t }] },
      { table: 'closings', type: 'upsert', rows: [{ household_id: household.id, month, closed_at: new Date().toISOString() }] });
    setConfirm(false); toast(`${monthLabel(month)} clôturé`);
  };
  const rows: [string, (l: (typeof r.lines)[number]) => number, boolean?][] = [
    ['A payé pour le commun', l => l.paidCommon], ['Sa part du commun', l => -l.share],
    ['A avancé pour quelqu’un', l => l.advanced], ['A reçu une avance', l => -l.received],
    ['A déjà remboursé', l => l.settledOut], ['A déjà reçu', l => -l.settledIn], ['Solde', l => l.balance, true],
  ];
  return (
    <div className="page">
      <header className="page-head"><h1>Bilan</h1><MonthPicker month={month} onChange={m => { setMonth(m); setConfirm(false); }} /></header>
      <section className="block">
        <div className="block-head"><h2>Détail du calcul</h2>
          {closed ? <button className="btn" onClick={() => { store.mutate({ table: 'closings', type: 'delete', match: { household_id: household.id, month } }); toast('Mois rouvert'); }}><LockOpen size={16} />Rouvrir le mois</button>
            : month <= monthOf(today()) && <button className="btn" onClick={() => (confirm ? close() : setConfirm(true))}><Lock size={16} />{confirm ? 'Confirmer la clôture' : 'Clôturer le mois'}</button>}
        </div>
        {confirm && <p className="note">Les dépenses et les revenus de ce mois ne pourront plus changer. Vous pourrez toujours le rouvrir.</p>}
        {closed && <p className="note">Mois clôturé. Les remboursements et versements restent possibles.</p>}
        <div className="scroll"><table>
          <thead><tr><td /> {r.lines.map(l => <th key={l.member.id} scope="col"><Dot m={l.member} />{l.member.name}</th>)}</tr></thead>
          <tbody>
            <tr><th scope="row">Part du revenu</th>{r.lines.map(l => <td key={l.member.id}>{percent(l.ratio)}</td>)}</tr>
            {rows.filter(([, f, k]) => k || r.lines.some(l => f(l))).map(([label, f, k]) => (
              <tr key={label} className={k ? 'total' : ''}><th scope="row">{label}</th>{r.lines.map(l => <td key={l.member.id}>{f(l) > 0 ? '+' : ''}{money(f(l) || 0)}</td>)}</tr>
            ))}
          </tbody></table></div>
        <p className="field-hint">Un solde positif est à recevoir, un solde négatif est à rembourser.{household.joint_account && ' Les achats payés par le compte commun n’entrent pas dans ce calcul.'}</p>
        {r.debts.map((x, i) => <div className="debt" key={i}><p><b>{x.from.name}</b> doit <b className="debt-amt">{money(x.cents)}</b> à <b>{x.to.name}</b></p><button className="btn" onClick={() => setSettle(i)}>Rembourser</button></div>)}
        {paid.length > 0 && <ul className="list">{paid.map(s => <li key={s.id} className="line"><span>{name(s.from_member)} a remboursé {name(s.to_member)}, {dayLabel(s.date)}{s.note && ` (${s.note})`}</span><b>{money(toCents(s.amount))}</b>
          <button className="icon-btn" aria-label="Supprimer ce remboursement" onClick={() => store.mutate({ table: 'settlements', type: 'delete', match: { id: s.id } })}><Trash2 size={18} /></button></li>)}</ul>}
      </section>
      <section className="block"><h2>Historique</h2>
        <ul className="list">{history.map(h => (
          <li key={h.month}><button className="expense" onClick={() => { setMonth(h.month); window.scrollTo({ top: 0 }); }}>
            <span><b>{monthLabel(h.month)}</b><small>{d.closings.some(c => c.month === h.month) ? 'Clôturé, ' : ''}{h.debts.length ? h.debts.map(x => `${x.from.name} doit ${money(x.cents)} à ${x.to.name}`).join(', ') : 'soldé'}</small></span>
            <b className="num">{money(h.total)}</b></button></li>))}</ul>
      </section>
      {settle !== null && r.debts[settle] && <SettleSheet debt={r.debts[settle]} month={month} date={today()} onClose={() => setSettle(null)} />}
    </div>
  );
}
