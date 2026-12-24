import { useState, type FormEvent } from 'react';
import { today } from '../lib/calc';
import { addDays, parseIngredient, placeFor, PLACES, quantity } from '../lib/kitchen';
import type { Place, ShoppingItem, StockItem } from '../lib/types';
import { useApp } from './app';
import { Choice, DeleteButton, Field, Sheet } from './kit';

const AHEAD: [string, number][] = [['3 jours', 3], ['1 semaine', 7], ['2 semaines', 14], ['1 mois', 30]];

/** Ajout à la chaîne : la fenêtre reste ouverte pour saisir le produit suivant. */
export function StockSheet({ item, place: first = 'frigo', onClose }: { item?: StockItem; place?: Place; onClose: () => void }) {
  const { store, household, toast } = useApp();
  const [text, setText] = useState(item ? item.name : '');
  const [qty, setQty] = useState(item ? quantity(item.qty, item.unit) : '');
  const [place, setPlace] = useState<Place>(item?.place ?? first);
  const [expires, setExpires] = useState(item?.expires ?? '');
  const [error, setError] = useState<string | null>(null);
  const t = today();
  const save = (e: FormEvent) => {
    e.preventDefault();
    // « œufs, lait, 1,5 kg de riz » : la virgule d'un nombre ne sépare pas.
    const many = item ? [] : text.split(/[,;\n](?!\d)/).map(parseIngredient).filter(i => i !== null);
    if (many.length > 1) {
      const at = new Date().toISOString();
      store.mutate({ table: 'stock_items', type: 'upsert', rows: many.map(i => ({ id: crypto.randomUUID(), household_id: household.id, ...i, place, expires: expires || null, created_at: at })) });
      done(`${many.length} produits ajoutés`); return;
    }
    const p = item ? parseIngredient(qty.trim() ? `${qty.trim()} ${text}` : text) : parseIngredient(text);
    if (!p || !text.trim()) { setError('Indiquez le produit.'); return; }
    if (item && qty.trim() && p.qty == null) { setError('Quantité illisible. Exemple : 500 g, 2 ou 1 l.'); return; }
    store.mutate({ table: 'stock_items', type: 'upsert', rows: [{ id: item?.id ?? crypto.randomUUID(), household_id: household.id, name: item ? text.trim() : p.name, qty: p.qty, unit: p.unit, place, expires: expires || null, created_at: item?.created_at ?? new Date().toISOString() }] });
    if (item) { toast('Produit enregistré'); onClose(); return; }
    done(`${p.name} ajouté`);
  };
  const done = (msg: string) => {
    toast(msg);
    setText(''); setExpires(''); setError(null);
    document.querySelector<HTMLElement>('dialog [data-autofocus]')?.focus();
  };
  return (
    <Sheet title={item ? 'Modifier le produit' : 'Ajouter au frigo'} onClose={onClose} footer={<>
      {item && <DeleteButton label="Supprimer" onConfirm={() => { store.mutate({ table: 'stock_items', type: 'delete', match: { id: item.id } }); toast('Produit supprimé'); onClose(); }} />}
      <button form="f-stock" className="btn primary grow">{item ? 'Enregistrer' : 'Ajouter'}</button></>}>
      <form id="f-stock" className="form" onSubmit={save}>
        <Field label="Produit" error={error} hint={item ? undefined : 'Plusieurs à la fois, avec des virgules : « 6 œufs, lait, 500 g de poulet ». La quantité est facultative.'}>
          <input data-autofocus={!item || undefined} value={text} maxLength={item ? 120 : 600} autoComplete="off" placeholder={item ? undefined : '4 yaourts'} onChange={e => { setText(e.target.value); setError(null); }} /></Field>
        {item && <Field label="Quantité restante"><input value={qty} maxLength={30} autoComplete="off" placeholder="Non suivie" onChange={e => { setQty(e.target.value); setError(null); }} /></Field>}
        <Choice label="Où" value={place} options={PLACES} onChange={setPlace} />
        <div className="field">
          <Field label="À consommer avant le"><input type="date" value={expires} onChange={e => setExpires(e.target.value)} /></Field>
          <div className="chips" role="group" aria-label="Date rapide">{AHEAD.map(([l, n]) => { const d = addDays(t, n); return <button type="button" key={n} className={'chip' + (expires === d ? ' on' : '')} aria-pressed={expires === d} onClick={() => setExpires(expires === d ? '' : d)}>{l}</button>; })}</div>
        </div>
      </form>
    </Sheet>
  );
}

/** Après les courses : ce qui vient d'être acheté passe au frigo, avec sa date si on la connaît. */
export function PutAwaySheet({ items, onClose }: { items: ShoppingItem[]; onClose: () => void }) {
  const { store, household, toast } = useApp();
  const [rows, setRows] = useState(() => items.map(i => { const place = placeFor(i.aisle); return { i, place, on: place !== 'placard' || i.qty != null, expires: '' }; }));
  const set = (id: string, p: Partial<(typeof rows)[number]>) => setRows(rs => rs.map(r => (r.i.id === id ? { ...r, ...p } : r)));
  const chosen = rows.filter(r => r.on);
  const save = () => {
    const at = new Date().toISOString();
    store.mutate({ table: 'stock_items', type: 'upsert', rows: chosen.map(({ i, place, expires }) => ({ id: crypto.randomUUID(), household_id: household.id, name: i.name, qty: i.qty ?? null, unit: i.unit ?? '', place, expires: expires || null, created_at: at })) });
    toast(chosen.length > 1 ? `${chosen.length} produits rangés` : '1 produit rangé');
    onClose();
  };
  return (
    <Sheet title="Ranger les courses" onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Passer</button>
      <button className="btn primary grow" disabled={!chosen.length} onClick={save}>Ranger {chosen.length || ''}</button></>}>
      <p className="muted">Les produits cochés rejoignent vos réserves. Notez la date des plus fragiles pour être prévenu à temps.</p>
      <ul className="list">{rows.map(r => (
        <li key={r.i.id} className="putaway">
          <label className="check"><input type="checkbox" checked={r.on} onChange={e => set(r.i.id, { on: e.target.checked })} /><span>{r.i.name}{quantity(r.i.qty, r.i.unit) && <small>{quantity(r.i.qty, r.i.unit)}</small>}</span></label>
          {r.on && <div className="two">
            <select aria-label={`Où ranger ${r.i.name}`} value={r.place} onChange={e => set(r.i.id, { place: e.target.value as Place })}>{PLACES.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}</select>
            <input type="date" aria-label={`Date limite de ${r.i.name}`} value={r.expires} onChange={e => set(r.i.id, { expires: e.target.value })} />
          </div>}
        </li>))}</ul>
    </Sheet>
  );
}
