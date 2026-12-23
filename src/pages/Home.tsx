import { useMemo, useState } from 'react';
import { ArrowRight, Check, Pencil } from 'lucide-react';
import { addMonths, byCategory, computeMonth, monthsWithData, today, type Line } from '../lib/calc';
import { expiring, expiryLabel } from '../lib/kitchen';
import { money, moneyShort, monthLabel, monthShort, percent } from '../lib/format';
import type { Expense } from '../lib/types';
import { useApp } from '../ui/app';
import { ExpenseSheet } from '../ui/ExpenseSheet';
import { BudgetSheet, DepositSheet, SettleSheet } from '../ui/MoneySheets';
import { Dot, Empty, MonthPicker } from '../ui/kit';
import { ExpenseRow } from './Expenses';

export function Home() {
  const { state, household, month, setMonth, go, addExpense } = useApp();
  const d = state.data;
  const r = useMemo(() => computeMonth(d, month), [d, month]);
  const trend = useMemo(() => Array.from({ length: 6 }, (_, i) => computeMonth(d, addMonths(month, i - 5))), [d, month]);
  const unsettled = useMemo(() => monthsWithData(d).filter(m => m < month && computeMonth(d, m).debts.length), [d, month]);
  const [edit, setEdit] = useState<Expense | null>(null);
  const [budget, setBudget] = useState(false);
  const [deposit, setDeposit] = useState<Line | null>(null);
  const [settle, setSettle] = useState<number | null>(null);
  const closed = d.closings.some(c => c.month === month);

  const cats = byCategory(r.expenses);
  const top = cats.slice(0, 6);
  const rest = cats.slice(6).reduce((s, c) => s + c.cents, 0);
  if (rest) top.push({ category: 'Autres catégories', cents: rest });
  const maxCat = Math.max(1, ...top.map(c => c.cents));
  const maxTrend = Math.max(1, ...trend.map(t => t.total));
  const recent = [...r.expenses].sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)).slice(0, 5);
  const sharing = r.lines.filter(l => l.ratio > 0);

  const now = today();
  const meals = d.meals.filter(m => m.date === now && !m.done).sort((a, b) => a.slot.localeCompare(b.slot));
  const soon = expiring(d.stock_items, now, 1);

  const splitBar = (
    <div className="split" role="img" aria-label={sharing.map(l => `${l.member.name} ${percent(l.ratio)}`).join(', ')}>
      {sharing.map(l => (
        <div key={l.member.id} style={{ flexGrow: l.ratio, flexBasis: 0 }}>
          <span className="split-pct">{percent(l.ratio)}</span>
        </div>
      ))}
    </div>
  );
  const unsettledLink = unsettled.length > 0 && (
      <button className="link" onClick={() => go('bilan')}>
        {unsettled.length === 1 ? `${monthLabel(unsettled[0])} n’est pas soldé` : `${unsettled.length} mois précédents ne sont pas soldés`}<ArrowRight size={16} />
      </button>
    );

  return (
    <div className="page">
      <header className="page-head"><h1>Accueil</h1><MonthPicker month={month} onChange={setMonth} /></header>

      {household.joint_account ? <>
        <section className="joint" aria-labelledby="t-joint">
          <div className="joint-top">
            <div>
              <h2 id="t-joint">Compte commun</h2>
              <p className="joint-total">{money(r.target)}</p>
              <p>{r.target ? 'à verser ensemble ce mois-ci' : 'Aucun montant mensuel défini'}</p>
            </div>
            <button className="btn on-dark" onClick={() => setBudget(true)} disabled={closed}><Pencil size={16} />{r.target ? 'Montant et revenus' : 'Définir le montant'}</button>
          </div>
          {splitBar}
          <ul className="quota">
            {r.lines.filter(l => l.quota || l.toDeposit).map(l => (
              <li key={l.member.id}>
                <div><b>{l.member.name}</b><span>{l.income === null ? 'revenu à saisir' : `${moneyShort(Math.round(l.income * 100))} de revenu`}</span></div>
                <div className="quota-amt">
                  <b>{money(l.quota)}</b>
                  {l.jointPersonal > 0 && <span>+ {money(l.jointPersonal)} d’achats individuels</span>}
                </div>
                {l.toDeposit > 0
                  ? <button className="btn on-dark" onClick={() => setDeposit(l)}>Reste {money(l.toDeposit)}</button>
                  : <button className="btn on-dark done" onClick={() => setDeposit(l)}><Check size={16} />{l.toDeposit < 0 ? `Versé, ${money(-l.toDeposit)} en plus` : 'Versé'}</button>}
              </li>
            ))}
          </ul>
          {r.target > 0 && (
            <p className="joint-foot">Payé depuis ce compte ce mois-ci : <b>{money(r.spentFromJoint)}</b>. {r.target >= r.spentFromJoint ? <>Il reste <b>{money(r.target - r.spentFromJoint)}</b> sur le montant prévu.</> : <>Le montant prévu est dépassé de <b>{money(r.spentFromJoint - r.target)}</b>.</>}</p>
          )}
        </section>

        <section className="block">
          <h2>À se rembourser</h2>
          {r.debts.length === 0 && <p className="muted">Personne ne doit rien pour {monthLabel(month).toLowerCase()}.</p>}
          {r.debts.map((x, i) => (
            <div className="debt" key={i}>
              <p><Dot m={x.from} /><b>{x.from.name}</b> doit <b className="debt-amt">{money(x.cents)}</b> à <b>{x.to.name}</b></p>
              <button className="btn" onClick={() => setSettle(i)}>Rembourser</button>
            </div>
          ))}
          {unsettledLink}
        </section>
      </> : (
        <section className="joint" aria-labelledby="t-debts">
          <div className="joint-top">
            <h2 id="t-debts">À se rembourser</h2>
            <button className="btn on-dark" onClick={() => setBudget(true)} disabled={closed}><Pencil size={16} />Revenus</button>
          </div>
          {r.debts.length === 0 && <p className="joint-total">Rien ce mois-ci</p>}
          {r.debts.map((x, i) => (
            <div className="joint-debt" key={i}>
              <div><p className="joint-total">{money(x.cents)}</p><p><b>{x.from.name}</b> doit cette somme à <b>{x.to.name}</b></p></div>
              <button className="btn on-dark" onClick={() => setSettle(i)}>Rembourser</button>
            </div>
          ))}
          {splitBar}
          <ul className="quota">
            {r.lines.filter(l => l.ratio > 0).map(l => (
              <li key={l.member.id}>
                <div><b>{l.member.name}</b><span>{l.income === null ? 'revenu à saisir' : `${moneyShort(Math.round(l.income * 100))} de revenu`}</span></div>
                <div className="quota-amt"><b>{money(l.share)}</b><span>sa part du commun</span></div>
              </li>
            ))}
          </ul>
          {unsettledLink}
        </section>
      )}

      {(meals.length > 0 || soon.length > 0) && <section className="block">
        <h2>Aujourd’hui en cuisine</h2>
        <ul className="list">
          {meals.map(m => <li key={m.id}><button className="expense" onClick={() => go('repas')}><span><b>{m.title}</b><small>{m.slot === 'midi' ? 'Ce midi' : 'Ce soir'}, {m.servings} pers.</small></span><ArrowRight size={16} /></button></li>)}
          {soon.slice(0, 3).map(s => <li key={s.id}><button className="expense" onClick={() => go('frigo')}><span><b>{s.name}</b><small>{expiryLabel(s.expires!, now)}</small></span><ArrowRight size={16} /></button></li>)}
        </ul>
        {soon.length > 3 && <button className="link" onClick={() => go('frigo')}>Voir les {soon.length} produits à finir<ArrowRight size={16} /></button>}
      </section>}

      <div className="cols">
        <section className="block">
          <h2>Dépenses du mois</h2>
          <p className="figure">{money(r.total)}</p>
          <p className="muted">{money(r.common)} en commun, {money(r.personal)} individuelles</p>
          {top.length > 0 && <ul className="bars">
            {top.map(c => (
              <li key={c.category} title={`${c.category} : ${money(c.cents)}, ${percent(c.cents / r.total)}`}>
                <span>{c.category}</span><b>{money(c.cents)}</b>
                <i style={{ width: `${(c.cents / maxCat) * 100}%` }} />
              </li>
            ))}
          </ul>}
        </section>
        <section className="block">
          <h2>Six derniers mois</h2>
          <div className="trend">
            {trend.map(t => (
              <button key={t.month} className={t.month === month ? 'on' : ''} onClick={() => setMonth(t.month)} title={`${monthLabel(t.month)} : ${money(t.total)}`} aria-label={`${monthLabel(t.month)}, ${money(t.total)}`}>
                <b>{t.total ? moneyShort(Math.round(t.total / 100) * 100) : ''}</b>
                <i style={{ height: `${(t.total / maxTrend) * 100}%` }} />
                <span>{monthShort(t.month)}</span>
              </button>
            ))}
          </div>
        </section>
      </div>

      <section className="block">
        <div className="block-head"><h2>Derniers achats</h2><button className="link" onClick={() => go('depenses')}>Tout voir<ArrowRight size={16} /></button></div>
        {recent.length ? <ul className="list">{recent.map(e => <ExpenseRow key={e.id} e={e} onClick={() => setEdit(e)} showDate />)}</ul>
          : <Empty title="Aucun achat ce mois-ci"><button className="btn primary" onClick={() => addExpense()}>Ajouter une dépense</button></Empty>}
      </section>

      {edit && <ExpenseSheet expense={edit} onClose={() => setEdit(null)} />}
      {budget && <BudgetSheet month={month} onClose={() => setBudget(false)} />}
      {deposit && <DepositSheet line={deposit} month={month} onClose={() => setDeposit(null)} />}
      {settle !== null && r.debts[settle] && <SettleSheet debt={r.debts[settle]} month={month} date={today()} onClose={() => setSettle(null)} />}
    </div>
  );
}
