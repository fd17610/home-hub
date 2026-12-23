import { useState, type FormEvent } from 'react';
import { activeMembers, monthOf, toCents, today } from '../lib/calc';
import { amountInput, dueLabel, money, parseAmount } from '../lib/format';
import type { Recurring } from '../lib/types';
import { useApp } from './app';
import { Choice, DeleteButton, Empty, Field, Sheet } from './kit';

const JOINT = 'compte-commun', COMMON = 'commune';

export function RecurringList({ onClose }: { onClose: () => void }) {
  const { state } = useApp();
  const [edit, setEdit] = useState<Recurring | null>(null);
  const rows = [...state.data.recurring].sort((a, b) => a.day - b.day);
  if (edit) return <RecurringSheet r={edit} onClose={() => setEdit(null)} />;
  return (
    <Sheet title="Dépenses récurrentes" onClose={onClose}>
      {rows.length > 0 ? <>
        <p className="muted">{money(rows.reduce((s, r) => s + toCents(r.amount), 0))} par mois, ajoutés automatiquement.</p>
        <ul className="list">{rows.map(r => (
          <li key={r.id}><button className="expense" onClick={() => setEdit(r)}>
            <span><b>{r.description || r.category}</b><small>Prochaine : {dueLabel(r.next_month, r.day)}</small></span><b className="num">{money(toCents(r.amount))}</b>
          </button></li>))}</ul>
      </> : <Empty title="Aucune dépense récurrente"><p className="muted">Ouvrez votre dernier loyer ou abonnement et cochez « Répéter chaque mois ». Il s’ajoutera ensuite tout seul.</p></Empty>}
    </Sheet>
  );
}

function RecurringSheet({ r, onClose }: { r: Recurring; onClose: () => void }) {
  const { state, store, household, toast } = useApp();
  const members = state.data.members.filter(m => activeMembers(state.data, monthOf(today())).includes(m) || m.id === r.paid_by || m.id === r.for_member);
  const [description, setDescription] = useState(r.description);
  const [amount, setAmount] = useState(amountInput(r.amount));
  const [category, setCategory] = useState(r.category);
  const [day, setDay] = useState(String(r.day));
  const [who, setWho] = useState<string>(r.for_member ?? COMMON);
  const [paidBy, setPaidBy] = useState<string>(r.paid_by ?? JOINT);
  const value = parseAmount(amount), n = Number(day);
  const [tried, setTried] = useState(false);
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!value || !(n >= 1 && n <= 31)) { setTried(true); return; }
    store.mutate({ table: 'recurring', type: 'upsert', rows: [{
      ...r, description: description.trim(), amount: value, category, day: n,
      kind: who === COMMON ? 'common' : 'personal', for_member: who === COMMON ? null : who, paid_by: paidBy === JOINT ? null : paidBy,
    }] });
    toast('Dépense récurrente modifiée'); onClose();
  };
  return (
    <Sheet title="Dépense récurrente" onClose={onClose} footer={<>
      <DeleteButton label="Arrêter" onConfirm={() => { store.mutate({ table: 'recurring', type: 'delete', match: { id: r.id } }); toast('Elle ne sera plus répétée'); onClose(); }} />
      <button form="f-rec" className="btn primary grow">Enregistrer</button>
    </>}>
      <form id="f-rec" className="form" onSubmit={save}>
        <p className="field-hint">Les changements s’appliquent à partir de la prochaine : {dueLabel(r.next_month, n >= 1 && n <= 31 ? n : r.day)}. Les dépenses déjà ajoutées ne changent pas.</p>
        <Field label="Libellé"><input value={description} maxLength={120} onChange={e => setDescription(e.target.value)} /></Field>
        <div className="two">
          <Field label="Montant" error={tried && !value ? 'Montant à saisir' : null}><input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></Field>
          <Field label="Jour du mois" error={tried && !(n >= 1 && n <= 31) ? 'De 1 à 31' : null}><input inputMode="numeric" value={day} onChange={e => setDay(e.target.value.replace(/\D/g, '').slice(0, 2))} /></Field>
        </div>
        <Field label="Catégorie"><select value={category} onChange={e => setCategory(e.target.value)}>{[...new Set([...household.categories, category])].map(c => <option key={c}>{c}</option>)}</select></Field>
        <Choice label="Pour qui" value={who} onChange={setWho} options={[{ value: COMMON, label: 'Commune' }, ...members.map(m => ({ value: m.id, label: m.name, color: m.color }))]} />
        <Choice label="Payée par" value={paidBy} onChange={setPaidBy} options={[...members.map(m => ({ value: m.id, label: m.name, color: m.color })), ...(household.joint_account || !r.paid_by ? [{ value: JOINT, label: 'Compte commun' }] : [])]} />
      </form>
    </Sheet>
  );
}
