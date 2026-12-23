import { useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { today } from '../lib/calc';
import { daysBetween, expiring, expiryLabel, PLACES, quantity, recipesWith } from '../lib/kitchen';
import type { Recipe, StockItem } from '../lib/types';
import { useApp } from '../ui/app';
import { Empty, KitchenTabs } from '../ui/kit';
import { MealSheet, type MealDraft } from '../ui/MealSheet';
import { RecipeView } from '../ui/RecipeSheets';
import { StockSheet } from '../ui/StockSheets';

export function Fridge() {
  const { state, store, toast } = useApp();
  const d = state.data, t = today();
  const [form, setForm] = useState<StockItem | 'new' | null>(null);
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [plan, setPlan] = useState<MealDraft | null>(null);
  const soon = expiring(d.stock_items, t);
  const finish = (s: StockItem) => {
    store.mutate({ table: 'stock_items', type: 'delete', match: { id: s.id } });
    toast(`${s.name} : terminé`, () => store.mutate({ table: 'stock_items', type: 'upsert', rows: [s] }));
  };
  const row = (s: StockItem, ideas = false) => {
    const urgent = s.expires && s.place !== 'congelateur' && daysBetween(t, s.expires) <= 1;
    const with_ = ideas && s.expires! >= t ? recipesWith(d, s.name).slice(0, 3) : [];
    return (
      <li key={s.id}>
        <div className="stock"><button className="expense" onClick={() => setForm(s)}><span><b>{s.name}</b>{s.expires && <small className={urgent ? 'urgent' : undefined}>{expiryLabel(s.expires, t)}</small>}</span><small className="num">{quantity(s.qty, s.unit)}</small></button>
          <button className="icon-btn" aria-label={`${s.name} est terminé`} onClick={() => finish(s)}><Check size={20} /></button></div>
        {with_.length > 0 && <div className="chips ideas" role="group" aria-label={`Recettes avec ${s.name}`}>{with_.map(r => <button key={r.id} className="chip" onClick={() => setRecipe(r)}>{r.name}</button>)}</div>}
      </li>);
  };
  return (
    <div className="page narrow">
      <KitchenTabs />
      <header className="page-head"><h1>Frigo</h1><button className="btn primary" onClick={() => setForm('new')}><Plus size={18} />Ajouter</button></header>
      {!d.stock_items.length && <Empty title="Rien en réserve pour l’instant"><p className="muted">Ajoutez ce qu’il vous reste, ou terminez vos courses : les articles achetés vous seront proposés ici.</p></Empty>}
      {soon.length > 0 && <section className="soon"><h2>À finir en premier</h2><ul className="list">{soon.map(s => row(s, true))}</ul></section>}
      {PLACES.map(p => {
        const rows = d.stock_items.filter(s => s.place === p.value && !soon.includes(s)).sort((a, b) => (a.expires ?? '9').localeCompare(b.expires ?? '9') || a.name.localeCompare(b.name, 'fr'));
        return rows.length > 0 && <section key={p.value} className="day"><h2>{p.label}</h2><ul className="list">{rows.map(s => row(s))}</ul></section>;
      })}
      {form && <StockSheet item={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
      {recipe && <RecipeView recipe={recipe} onClose={() => setRecipe(null)} onPlan={servings => { setPlan({ date: t, slot: 'soir', recipe, servings }); setRecipe(null); }} />}
      {plan && <MealSheet draft={plan} onClose={() => setPlan(null)} />}
    </div>
  );
}
