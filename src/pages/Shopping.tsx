import { useMemo, useState, type FormEvent } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { suggestions } from '../lib/calc';
import { isFood, parseIngredient, quantity } from '../lib/kitchen';
import type { ShoppingItem } from '../lib/types';
import { useApp } from '../ui/app';
import { Empty, KitchenTabs } from '../ui/kit';
import { PutAwaySheet } from '../ui/StockSheets';

export function Shopping() {
  const { state, store, household, addExpense, toast } = useApp();
  const d = state.data;
  const [store_, setStore] = useState('Tous');
  const [name, setName] = useState('');
  const [aisle, setAisle] = useState(household.aisles[0] ?? 'Autres');
  const items = useMemo(() => d.shopping_items.filter(i => !i.archived && (store_ === 'Tous' || i.store === store_ || i.store === 'Tous')), [d.shopping_items, store_]);
  const sugg = useMemo(() => suggestions(d, name), [d, name]);
  const todo = items.filter(i => !i.checked).length;
  const done = items.filter(i => i.checked);

  const [putAway, setPutAway] = useState<ShoppingItem[] | null>(null);

  const add = (n: string, a: string, s: string, qty: number | null = null, unit = '') => {
    if (!n.trim()) return;
    store.mutate({ table: 'shopping_items', type: 'upsert', rows: [{ id: crypto.randomUUID(), household_id: household.id, name: n.trim(), aisle: a, store: s, checked: false, archived: false, qty, unit, created_at: new Date().toISOString() }] });
    setName('');
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    // « 2 kg de carottes » : la quantité est rangée à part du nom.
    const i = parseIngredient(name);
    if (!i) return;
    const known = suggestions(d, i.name).find(s => s.name.toLowerCase() === i.name.toLowerCase());
    add(i.name, known?.aisle ?? aisle, store_, i.qty, i.unit);
  };
  const toggle = (i: ShoppingItem) => store.mutate({ table: 'shopping_items', type: 'upsert', rows: [{ ...i, checked: !i.checked }] });
  const finish = () => {
    store.mutate({ table: 'shopping_items', type: 'upsert', rows: done.map(i => ({ ...i, archived: true })) });
    toast(done.length > 1 ? `${done.length} articles rangés` : '1 article rangé');
    const food = done.filter(isFood);
    if (food.length) setPutAway(food); else ticket();
  };
  const ticket = () => {
    setPutAway(null);
    addExpense({ kind: 'common', description: store_ === 'Tous' ? 'Courses' : store_, category: household.categories.includes('Alimentation') ? 'Alimentation' : undefined });
  };

  const order = [...household.aisles, ...new Set(items.map(i => i.aisle).filter(a => !household.aisles.includes(a)))];
  return (
    <div className="page narrow">
      <KitchenTabs />
      <header className="page-head"><h1>Courses</h1><p className="muted">{todo ? `${todo} à prendre` : 'Tout est pris'}</p></header>
      <div className="chips" role="group" aria-label="Magasin">
        {['Tous', ...household.stores].map(s => <button key={s} className={'chip' + (s === store_ ? ' on' : '')} aria-pressed={s === store_} onClick={() => setStore(s)}>{s}</button>)}
      </div>
      <form className="add-item" onSubmit={submit}>
        <input aria-label="Article à ajouter" placeholder="Ajouter un article" value={name} maxLength={120} autoComplete="off" enterKeyHint="done" onChange={e => setName(e.target.value)} />
        <select aria-label="Rayon" value={aisle} onChange={e => setAisle(e.target.value)}>{household.aisles.map(a => <option key={a}>{a}</option>)}</select>
        <button className="btn primary icon" aria-label="Ajouter"><Plus size={20} /></button>
      </form>
      {sugg.length > 0 && <div className="chips sugg" role="group" aria-label="Suggestions">{sugg.map(s => <button key={s.name} className="chip" onClick={() => add(s.name, s.aisle, s.store)}><Plus size={14} />{s.name}</button>)}</div>}
      {!items.length && <Empty title="La liste est vide"><p className="muted">Ajoutez un article ci-dessus. Il apparaît aussitôt sur l’autre téléphone.</p></Empty>}
      {order.map(a => {
        const g = items.filter(i => i.aisle === a).sort((x, y) => Number(x.checked) - Number(y.checked) || x.created_at.localeCompare(y.created_at));
        return g.length > 0 && (
          <section key={a} className="day"><h2>{a}</h2>
            <ul className="list">{g.map(i => (
              <li key={i.id} className={'item' + (i.checked ? ' off' : '')}>
                <label><input type="checkbox" checked={i.checked} onChange={() => toggle(i)} /><span className="box"><Check size={16} strokeWidth={3} /></span>
                  <span className="item-name">{i.name}{quantity(i.qty, i.unit) && <small> {quantity(i.qty, i.unit)}</small>}</span>{store_ === 'Tous' && i.store !== 'Tous' && <small>{i.store}</small>}</label>
                <button className="icon-btn" aria-label={`Retirer ${i.name}`} onClick={() => store.mutate({ table: 'shopping_items', type: 'delete', match: { id: i.id } })}><X size={18} /></button>
              </li>))}</ul>
          </section>
        );
      })}
      {done.length > 0 && <div className="finish"><button className="btn primary grow" onClick={finish}>Terminer et saisir le ticket</button></div>}
      {putAway && <PutAwaySheet items={putAway} onClose={ticket} />}
    </div>
  );
}
