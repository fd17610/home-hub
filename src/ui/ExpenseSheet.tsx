import { useMemo, useState, type FormEvent } from 'react';
import { activeMembers, addMonths, monthOf, split, toCents, today, weights } from '../lib/calc';
import { amountInput, dueLabel, money, monthLabel, parseAmount, percent } from '../lib/format';
import type { Expense } from '../lib/types';
import { useApp, type AddPreset } from './app';
import { Choice, DeleteButton, Dot, Field, Sheet } from './kit';

const JOINT = 'compte-commun';

export function ExpenseSheet({ expense, preset, onClose }: { expense?: Expense; preset?: AddPreset; onClose: () => void }) {
  const { state, store, household, me, toast, discuss } = useApp();
  const d = state.data;
  const [amount, setAmount] = useState(expense || preset?.amount ? amountInput(expense?.amount ?? preset!.amount!) : '');
  const [kind, setKind] = useState<'common' | 'personal'>(expense?.kind ?? preset?.kind ?? 'common');
  const [paidBy, setPaidBy] = useState<string>(expense ? expense.paid_by ?? JOINT : preset?.paid_by !== undefined ? preset.paid_by ?? JOINT : me?.id ?? JOINT);
  const [forWho, setForWho] = useState<string>(expense?.for_member ?? preset?.for_member ?? me?.id ?? d.members[0]?.id ?? '');
  const [description, setDescription] = useState(expense?.description ?? preset?.description ?? '');
  const [date, setDate] = useState(expense?.date ?? preset?.date ?? today());
  const [category, setCategory] = useState(expense?.category ?? preset?.category ?? household.categories[0] ?? 'Autres');
  const [touched, setTouched] = useState(!!expense || !!preset?.category);
  const [error, setError] = useState<string | null>(null);
  const [repeat, setRepeat] = useState(false);

  const month = monthOf(date || today());
  const closed = d.closings.some(c => c.month === month) || (!!expense && d.closings.some(c => c.month === monthOf(expense.date)));
  const members = useMemo(() => {
    const act = activeMembers(d, month);
    const extra = d.members.filter(m => !act.includes(m) && (m.id === expense?.paid_by || m.id === expense?.for_member));
    return [...act, ...extra];
  }, [d, month, expense]);
  const value = parseAmount(amount);
  // Première répétition : le mois qui suit, jamais dans le passé.
  const nextMonth = addMonths([month, monthOf(today())].sort()[1], 1);
  const day = Number((date || today()).slice(8));
  const w = weights(d, month);
  const parts = value && kind === 'common' ? split(toCents(value), w) : null;

  // Même libellé qu'avant : on reprend la catégorie utilisée la dernière fois.
  const onDescription = (s: string) => {
    setDescription(s);
    if (touched) return;
    const k = s.trim().toLowerCase();
    const last = k && d.expenses.filter(e => e.description.toLowerCase() === k).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (last) setCategory(last.category);
  };
  const labels = useMemo(() => [...new Set([...d.expenses].sort((a, b) => b.date.localeCompare(a.date)).map(e => e.description).filter(Boolean))].slice(0, 40), [d.expenses]);

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!value) { setError('Saisissez un montant, par exemple 12,50.'); return; }
    if (!date) return;
    store.mutate({
      table: 'expenses', type: 'upsert', rows: [{
        id: expense?.id ?? crypto.randomUUID(), household_id: household.id, date, category, description: description.trim(), amount: value,
        kind, paid_by: paidBy === JOINT ? null : paidBy, for_member: kind === 'personal' ? forWho : null,
        created_at: expense?.created_at ?? new Date().toISOString(),
      }],
    });
    if (repeat) store.mutate({
      table: 'recurring', type: 'upsert', rows: [{
        id: crypto.randomUUID(), household_id: household.id, description: description.trim(), category, amount: value, kind,
        paid_by: paidBy === JOINT ? null : paidBy, for_member: kind === 'personal' ? forWho : null,
        day, next_month: nextMonth, created_at: new Date().toISOString(),
      }],
    });
    toast(repeat ? 'Dépense enregistrée, répétée chaque mois' : expense ? 'Dépense modifiée' : `${money(toCents(value))} ajoutés`);
    onClose();
  };

  return (
    <Sheet title={expense ? 'Modifier la dépense' : 'Nouvelle dépense'} onClose={onClose}
      footer={<>
        {expense && <button type="button" className="btn" onClick={() => { onClose(); discuss(expense); }}>En parler</button>}
        {expense && !closed && <DeleteButton label="Supprimer" onConfirm={() => { store.mutate({ table: 'expenses', type: 'delete', match: { id: expense.id } }); toast('Dépense supprimée'); onClose(); }} />}
        <button form="f-expense" className="btn primary grow" disabled={closed}>{expense ? 'Enregistrer' : 'Ajouter la dépense'}</button>
      </>}>
      <form id="f-expense" onSubmit={save} className="form">
        <label className="amount">
          <span className="sr">Montant en euros</span>
          <input data-autofocus={expense ? undefined : ''} inputMode="decimal" autoComplete="off" placeholder="0,00" value={amount}
            onChange={e => { setAmount(e.target.value); setError(null); }} aria-invalid={!!error} />
          <span aria-hidden>€</span>
        </label>
        {error && <p className="field-error center" role="alert">{error}</p>}
        {closed && <p className="note">{monthLabel(month)} est clôturé. Rouvrez-le depuis le bilan pour modifier ses dépenses.</p>}
        <Choice label="Type" value={kind} onChange={setKind} options={[{ value: 'common', label: 'Commune' }, { value: 'personal', label: 'Individuelle' }]} />
        {kind === 'personal' && <Choice label="Pour qui" value={forWho} onChange={setForWho} options={members.map(m => ({ value: m.id, label: m.name, color: m.color }))} />}
        <Choice label="Payée par" value={paidBy} onChange={setPaidBy}
          options={[...members.map(m => ({ value: m.id, label: m.name, color: m.color })), ...(household.joint_account || paidBy === JOINT ? [{ value: JOINT, label: 'Compte commun' }] : [])]} />
        <Field label="Libellé (facultatif)">
          <input value={description} maxLength={120} list="labels" placeholder="Carrefour, essence, pharmacie" onChange={e => onDescription(e.target.value)} />
          <datalist id="labels">{labels.map(l => <option key={l} value={l} />)}</datalist>
        </Field>
        <div className="two">
          <Field label="Catégorie">
            <select value={category} onChange={e => { setCategory(e.target.value); setTouched(true); }}>
              {[...new Set([...household.categories, category])].map(c => <option key={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Date"><input type="date" required value={date} onChange={e => setDate(e.target.value)} /></Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={repeat} onChange={e => setRepeat(e.target.checked)} />
          <span>Répéter chaque mois{repeat && <small>Prochaine fois : {dueLabel(nextMonth, day)}</small>}</span>
        </label>
        {parts && paidBy !== JOINT && (
          <div className="preview">
            {w.map(x => <div key={x.member.id} className="row"><span><Dot m={x.member} />Part {x.member.name}, {percent(x.ratio)}</span><b>{money(parts.get(x.member.id) ?? 0)}</b></div>)}
          </div>
        )}
        {parts && paidBy === JOINT && <p className="field-hint">Payée par le compte commun : rien à se rembourser entre vous.</p>}
        {kind === 'personal' && paidBy !== forWho && value && (
          <p className="field-hint">{paidBy === JOINT ? 'Ce montant s’ajoutera au virement que cette personne doit faire sur le compte commun.' : 'Avance : ce montant sera à rembourser en entier.'}</p>
        )}
      </form>
    </Sheet>
  );
}
