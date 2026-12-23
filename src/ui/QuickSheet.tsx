import { useMemo, useRef, useState, type FormEvent } from 'react';
import { activeMembers, monthOf, toCents, today } from '../lib/calc';
import { dayLabel, money, monthLabel } from '../lib/format';
import { frequent, parseQuick, type Draft } from '../lib/quick';
import { useApp, type AddPreset } from './app';
import { Choice, Sheet } from './kit';

const JOINT = 'compte-commun', COMMON = 'commune';

/** Enregistre une saisie rapide, avec possibilité d'annuler juste après. */
export function useAddDraft() {
  const { state, store, household, toast } = useApp();
  return (x: Draft): boolean => {
    if (state.data.closings.some(c => c.month === monthOf(x.date))) { toast(`${monthLabel(monthOf(x.date))} est clôturé`); return false; }
    const id = crypto.randomUUID();
    store.mutate({ table: 'expenses', type: 'upsert', rows: [{ ...x, id, household_id: household.id, created_at: new Date().toISOString() }] });
    toast(`${x.description || x.category}, ${money(toCents(x.amount))} ajoutés`, () => store.mutate({ table: 'expenses', type: 'delete', match: { id } }));
    return true;
  };
}

export function QuickSheet({ kind, onClose, onDetails }: { kind: 'common' | 'personal'; onClose: () => void; onDetails: (p: AddPreset) => void }) {
  const { state, me, household } = useApp();
  const d = state.data;
  const add = useAddDraft();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  // Choix faits à la main : ils l'emportent sur ce qui est écrit.
  const [forWho, setForWho] = useState<string | null>(kind === 'personal' ? me?.id ?? null : null);
  const [paidBy, setPaidBy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const labels = useMemo(() => frequent(d, today()), [d]);
  const read = useMemo(() => parseQuick(text, d, me, today()), [text, d, me]);
  const members = activeMembers(d, monthOf(read?.date ?? today()));

  const who = forWho ?? read?.for_member ?? COMMON;
  const payer = paidBy ?? (read ? read.paid_by : me?.id) ?? (household.joint_account ? JOINT : members[0]?.id ?? JOINT);
  const draft: Draft | null = read && {
    ...read, kind: who === COMMON ? 'common' : 'personal', for_member: who === COMMON ? null : who, paid_by: payer === JOINT ? null : payer,
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft) { setError(true); input.current?.focus(); return; }
    if (add(draft)) onClose();
  };
  const details = () => onDetails(draft ? { ...draft } : { kind: who === COMMON ? 'common' : 'personal', description: text.trim() || undefined });

  return (
    <Sheet title="Ajout rapide" onClose={onClose} footer={<>
      <button type="button" className="btn" onClick={details}>Plus de détails</button>
      <button form="f-quick" className="btn primary grow">{draft ? `Ajouter ${money(toCents(draft.amount))}` : 'Ajouter'}</button>
    </>}>
      <form id="f-quick" className="form" onSubmit={submit}>
        <div className="field">
          <input ref={input} data-autofocus="" aria-label="Achat et montant" className="quick" placeholder="Leclerc 42,50" value={text} maxLength={200}
            autoComplete="off" enterKeyHint="done" aria-invalid={error} onChange={e => { setText(e.target.value); setError(false); }} />
          {error ? <span className="field-error" role="alert">Ajoutez un montant, par exemple « Leclerc 42,50 ».</span>
            : <span className="field-hint" aria-live="polite">{draft ? `${draft.description || 'Sans libellé'}, ${draft.category.toLowerCase()}, ${draft.date === today() ? 'aujourd’hui' : dayLabel(draft.date)}` : (household.joint_account ? 'Vous pouvez aussi écrire « hier », « pour… » ou « compte commun ».' : 'Vous pouvez aussi écrire « hier » ou « pour… ».')}</span>}
        </div>
        {!text && labels.length > 0 && <div className="chips" role="group" aria-label="Achats fréquents">
          {labels.map(l => <button key={l} type="button" className="chip" onClick={() => { setText(l + ' '); input.current?.focus(); }}>{l}</button>)}
        </div>}
        <Choice label="Pour qui" value={who} onChange={setForWho}
          options={[{ value: COMMON, label: 'Commune' }, ...members.map(m => ({ value: m.id, label: m.name, color: m.color }))]} />
        <Choice label="Payée par" value={payer} onChange={setPaidBy}
          options={[...members.map(m => ({ value: m.id, label: m.name, color: m.color })), ...(household.joint_account ? [{ value: JOINT, label: 'Compte commun' }] : [])]} />
      </form>
    </Sheet>
  );
}
