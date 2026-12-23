import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { addMonths, monthOf, today } from '../lib/calc';
import { monthLabel } from '../lib/format';
import type { Member, Month } from '../lib/types';

export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  // L'attribut autoFocus de React agit avant l'ouverture de la fenêtre : on place donc le curseur ici.
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); d.querySelector<HTMLElement>('[data-autofocus]')?.focus(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={id}
      onCancel={e => { e.preventDefault(); onClose(); }}
      onMouseDown={e => { if (e.target === ref.current) onClose(); }}>
      <div className="sheet-in">
        <header className="sheet-head">
          <h2 id={id}>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer"><X size={20} /></button>
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <footer className="sheet-foot">{footer}</footer>}
      </div>
    </dialog>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {error ? <span className="field-error" role="alert">{error}</span> : hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string; color?: string }[]; onChange: (v: T) => void }) {
  const name = useId();
  return (
    <fieldset className="choice">
      <legend className="field-label">{label}</legend>
      <div className="choice-row">
        {options.map(o => (
          <label key={o.value} className={'chip' + (o.value === value ? ' on' : '')}>
            <input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} />
            {o.color && <i className="dot" style={{ background: o.color }} />}{o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function MonthPicker({ month, onChange, max = addMonths(monthOf(today()), 1) }: { month: Month; onChange: (m: Month) => void; max?: Month }) {
  return (
    <div className="month">
      <button className="icon-btn" aria-label="Mois précédent" onClick={() => onChange(addMonths(month, -1))}><ChevronLeft size={20} /></button>
      <span aria-live="polite">{monthLabel(month)}</span>
      <button className="icon-btn" aria-label="Mois suivant" disabled={month >= max} onClick={() => onChange(addMonths(month, 1))}><ChevronRight size={20} /></button>
    </div>
  );
}

export const Dot = ({ m }: { m: Pick<Member, 'color'> }) => <i className="dot" style={{ background: m.color }} />;

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><p className="empty-title">{title}</p>{children}</div>;
}

/** Bouton de suppression en deux temps : le second appui confirme. */
export function DeleteButton({ label, onConfirm }: { label: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(t); }, [armed]);
  return (
    <button type="button" className={'btn ' + (armed ? 'danger' : 'quiet-danger')} onClick={() => (armed ? onConfirm() : setArmed(true))}>
      {armed ? 'Confirmer la suppression' : label}
    </button>
  );
}
