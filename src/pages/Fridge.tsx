import { useMemo, useState } from 'react';
import { Check, ChevronRight, Plus } from 'lucide-react';
import { today } from '../lib/calc';
import { BASE_RECIPES } from '../lib/baseRecipes';
import { alertLabel, daysBetween, expiring, expiryLabel, mealIdeas, PLACES, quantity } from '../lib/kitchen';
import type { Recipe, StockItem } from '../lib/types';
import { useApp } from '../ui/app';
import { Empty, KitchenTabs } from '../ui/kit';
import { MealSheet, type MealDraft } from '../ui/MealSheet';
import { RecipeView } from '../ui/RecipeSheets';
import { StockSheet } from '../ui/StockSheets';

export function Fridge() {
  const { state, store, household, toast } = useApp();
  const d = state.data, t = today();
  const [form, setForm] = useState<StockItem | 'new' | null>(null);
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [plan, setPlan] = useState<MealDraft | null>(null);
  const soon = expiring(d.stock_items, t);
  const people = Math.max(1, d.members.filter(m => !m.left_month).length);
  const ideas = useMemo(() => mealIdeas(d, BASE_RECIPES, people, t), [d, people, t]);
  const [all, setAll] = useState(false);
  const finish = (s: StockItem) => {
    store.mutate({ table: 'stock_items', type: 'delete', match: { id: s.id } });
    toast(`${s.name} : terminé`, () => store.mutate({ table: 'stock_items', type: 'upsert', rows: [s] }));
  };
  const row = (s: StockItem) => {
    const urgent = s.expires && s.place !== 'congelateur' && daysBetween(t, s.expires) <= 1;
    return (
      <li key={s.id}>
        <div className="stock"><button className="expense" onClick={() => setForm(s)}><span><b>{s.name}</b>{s.expires && <small className={urgent ? 'urgent' : undefined}>{expiryLabel(s.expires, t)}</small>}</span><small className="num">{quantity(s.qty, s.unit)}</small></button>
          <button className="icon-btn" aria-label={`${s.name} est terminé`} onClick={() => finish(s)}><Check size={20} /></button></div>
      </li>);
  };
  return (
    <div className="page narrow">
      <KitchenTabs />
      <header className="page-head"><h1>Frigo</h1><button className="btn primary" onClick={() => setForm('new')}><Plus size={18} />Ajouter</button></header>
      {!d.stock_items.length && <Empty title="Rien en réserve pour l’instant"><p className="muted">Notez ce que vous avez : des idées de repas s’affichent aussitôt. À la fin des courses, vos achats vous seront aussi proposés ici.</p></Empty>}
      {soon.length > 0 && <section className="soon"><h2>À finir en premier</h2><ul className="list">{soon.map(s => row(s))}</ul></section>}
      {ideas.length > 0 && <section className="block"><h2>Que cuisiner avec ça ?</h2>
        <ul className="list">{ideas.slice(0, all ? 15 : 4).map(({ recipe: r, missing, saves }) => (
          <li key={r.id}><button className="expense" onClick={() => setRecipe(r)}><span><b>{r.name}</b>
            <small>{missing.length ? `Il manque : ${missing.map(i => i.name.toLowerCase()).join(', ')}` : 'Vous avez tout'}</small>
            {saves.length > 0 && <small className="saves">Permet de finir : {saves.map(s => s.name.toLowerCase()).join(', ')}</small>}</span><ChevronRight size={18} /></button></li>))}</ul>
        {!all && ideas.length > 4 && <button className="link" onClick={() => setAll(true)}>Voir d’autres idées</button>}
      </section>}
      {d.stock_items.length > 0 && !ideas.length && <p className="note idle">Ajoutez quelques produits de plus pour recevoir des idées de repas.</p>}
      {PLACES.map(p => {
        const rows = d.stock_items.filter(s => s.place === p.value && !soon.includes(s)).sort((a, b) => (a.expires ?? '9').localeCompare(b.expires ?? '9') || a.name.localeCompare(b.name, 'fr'));
        return rows.length > 0 && <section key={p.value} className="day"><h2>{p.label}</h2><ul className="list">{rows.map(s => row(s))}</ul></section>;
      })}
      {d.stock_items.length > 0 && <p className="muted alert-line">{alertLabel(household) ? `Alerte ${alertLabel(household)}.` : 'Alerte désactivée.'} <a className="link" href="#reglages">Régler</a></p>}
      {form && <StockSheet item={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
      {recipe && <RecipeView recipe={recipe} servings={people} onClose={() => setRecipe(null)} onPlan={servings => { setPlan({ date: t, slot: 'soir', recipe, servings }); setRecipe(null); }} />}
      {plan && <MealSheet draft={plan} onClose={() => setPlan(null)} />}
    </div>
  );
}
