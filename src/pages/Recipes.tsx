import { useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { today } from '../lib/calc';
import { productKey } from '../lib/kitchen';
import type { Recipe } from '../lib/types';
import { useApp } from '../ui/app';
import { Empty, KitchenTabs } from '../ui/kit';
import { MealSheet, type MealDraft } from '../ui/MealSheet';
import { RecipeForm, RecipeView } from '../ui/RecipeSheets';

export function Recipes() {
  const { state } = useApp();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Recipe | null>(null);
  const [form, setForm] = useState<Recipe | 'new' | null>(null);
  const [plan, setPlan] = useState<MealDraft | null>(null);
  const k = productKey(q), all = state.data.recipes;
  // On cherche aussi par ingrédient : « poulet » trouve le colombo.
  const rows = all.filter(r => !k || productKey(r.name).includes(k) || r.ingredients.some(i => productKey(i.name).includes(k))).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return (
    <div className="page narrow">
      <KitchenTabs />
      <header className="page-head"><h1>Recettes</h1><button className="btn primary" onClick={() => setForm('new')}><Plus size={18} />Ajouter</button></header>
      {all.length > 5 && <label className="search"><Search size={18} /><input type="search" aria-label="Chercher une recette ou un ingrédient" placeholder="Recette ou ingrédient" value={q} onChange={e => setQ(e.target.value)} /></label>}
      {!all.length && <Empty title="Votre carnet est vide"><p className="muted">Ajoutez vos plats habituels. Leurs ingrédients rempliront ensuite la liste de courses tout seuls.</p></Empty>}
      {all.length > 0 && !rows.length && <Empty title="Aucune recette trouvée" />}
      <ul className="list">{rows.map(r => (
        <li key={r.id}><button className="expense" onClick={() => setOpen(r)}><span><b>{r.name}</b><small>{r.ingredients.length ? r.ingredients.slice(0, 4).map(i => i.name).join(', ') + (r.ingredients.length > 4 ? '…' : '') : 'Sans ingrédients'}</small></span><small className="num">{r.servings} pers.</small></button></li>))}</ul>
      {open && <RecipeView recipe={open} onClose={() => setOpen(null)} onEdit={() => { setForm(open); setOpen(null); }} onPlan={servings => { setPlan({ date: today(), slot: 'soir', recipe: open, servings }); setOpen(null); }} />}
      {form && <RecipeForm recipe={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
      {plan && <MealSheet draft={plan} onClose={() => setPlan(null)} />}
    </div>
  );
}
