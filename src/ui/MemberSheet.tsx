import { useState, type FormEvent } from 'react';
import { incomeOf } from '../lib/calc';
import { amountInput, monthLabel, parseAmount } from '../lib/format';
import type { Op } from '../lib/store';
import type { Member, Month } from '../lib/types';
import { useApp } from './app';
import { Choice, Field, Sheet } from './kit';

export const COLORS = [
  { value: '#2a78d6', label: 'Bleu' }, { value: '#eb6834', label: 'Orange' }, { value: '#1baf7a', label: 'Vert' },
  { value: '#4a3aa7', label: 'Violet' }, { value: '#e87ba4', label: 'Rose' },
];

export function MemberSheet({ member, month, next, nextLabel, onClose }: { member?: Member; month: Month; next: Month; nextLabel: string; onClose: () => void }) {
  const { state, store, household, toast } = useApp();
  const d = state.data;
  const cur = member ? incomeOf(d, member.id, month) : null;
  const [name, setName] = useState(member?.name ?? '');
  const [income, setIncome] = useState(cur === null ? '' : amountInput(cur));
  const [color, setColor] = useState(member?.color ?? COLORS.find(c => !d.members.some(m => m.color === c.value))?.value ?? COLORS[0].value);
  const [error, setError] = useState<string | null>(null);
  const closed = d.closings.some(c => c.month === month);
  const save = (e: FormEvent) => {
    e.preventDefault();
    const v = income.trim() ? parseAmount(income) : null;
    if (!name.trim()) { setError('Indiquez un prénom.'); return; }
    if (income.trim() && v === null) { setError('Vérifiez le revenu : chiffres uniquement, par exemple 1850.'); return; }
    if (d.members.some(m => m.id !== member?.id && m.name.toLowerCase() === name.trim().toLowerCase())) { setError('Ce prénom est déjà utilisé dans le foyer.'); return; }
    const id = member?.id ?? crypto.randomUUID();
    const row: Member = { id, household_id: household.id, user_id: member?.user_id ?? null, name: name.trim(), color, left_month: member?.left_month ?? null, created_at: member?.created_at ?? new Date().toISOString() };
    const ops: Op[] = [{ table: 'members', type: 'upsert', rows: [row] }];
    if (v !== null && v !== cur && !closed) ops.push({ table: 'incomes', type: 'upsert', rows: [{ household_id: household.id, member_id: id, month, amount: v }] });
    store.mutate(...ops); toast('Membre enregistré'); onClose();
  };
  const leave = (m: Month | null) => { store.mutate({ table: 'members', type: 'upsert', rows: [{ ...member!, left_month: m }] }); toast(m ? 'Participation arrêtée' : 'Participation reprise'); onClose(); };
  const palette = COLORS.some(c => c.value === color) ? COLORS : [...COLORS, { value: color, label: 'Actuelle' }];
  return (
    <Sheet title={member ? member.name : 'Nouveau membre'} onClose={onClose} footer={<button form="f-member" className="btn primary grow">Enregistrer</button>}>
      <form id="f-member" className="form" onSubmit={save}>
        <Field label="Prénom"><input value={name} maxLength={60} onChange={e => setName(e.target.value)} /></Field>
        <Field label="Revenu mensuel net" hint={closed ? `${monthLabel(month)} est clôturé : rouvrez-le pour changer le revenu.` : `Appliqué à partir de ${monthLabel(month).toLowerCase()}.`}><input inputMode="decimal" value={income} disabled={closed} onChange={e => setIncome(e.target.value)} /></Field>
        <Choice label="Couleur" value={color} onChange={setColor} options={palette.map(c => ({ ...c, color: c.value }))} />
        {member && (member.left_month
          ? <button type="button" className="btn" onClick={() => leave(null)}>Reprendre la participation</button>
          : d.members.length > 1 && <button type="button" className="btn" onClick={() => leave(next)}>Ne plus compter à partir de {nextLabel}</button>)}
        {error && <p className="field-error" role="alert">{error}</p>}
      </form>
    </Sheet>
  );
}
