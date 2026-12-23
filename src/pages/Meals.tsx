import { useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Plus, ShoppingBasket } from 'lucide-react';
import { today } from '../lib/calc';
import { dayLabel } from '../lib/format';
import { addDays, listOps, quantity, shoppingNeeds, toList, weekOf } from '../lib/kitchen';
import type { Meal, Recipe, Slot } from '../lib/types';
import { useApp } from '../ui/app';
import { KitchenTabs, Sheet } from '../ui/kit';
import { MealSheet, type MealDraft } from '../ui/MealSheet';
import { RecipeView } from '../ui/RecipeSheets';

const SLOTS: [Slot, string][] = [['midi', 'Midi'], ['soir', 'Soir']];
const short = (d: string) => { const [y, m, n] = d.split('-').map(Number); return new Date(y, m - 1, n).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }); };

export function Meals() {
  const { state } = useApp();
  const d = state.data, t = today();
  const [week, setWeek] = useState(() => weekOf(t));
  const [draft, setDraft] = useState<MealDraft | null>(null);
  const [edit, setEdit] = useState<Meal | null>(null);
  const [recipe, setRecipe] = useState<{ r: Recipe; n: number } | null>(null);
  const [listing, setListing] = useState<Meal[] | null>(null);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const meals = d.meals.filter(m => m.date >= days[0] && m.date <= days[6]);
  const missing = meals.filter(m => toList(d, m, t));
  const listed = meals.some(m => m.listed > 0 && m.date >= t);
  return (
    <div className="page narrow">
      <KitchenTabs />
      <header className="page-head"><h1>Repas</h1>
        <div className="month">
          <button className="icon-btn" aria-label="Semaine précédente" onClick={() => setWeek(addDays(week, -7))}><ChevronLeft size={20} /></button>
          <span aria-live="polite">{week === weekOf(t) ? 'Cette semaine' : `${short(days[0])} au ${short(days[6])}`}</span>
          <button className="icon-btn" aria-label="Semaine suivante" onClick={() => setWeek(addDays(week, 7))}><ChevronRight size={20} /></button>
        </div>
      </header>
      {missing.length > 0 ? <button className="btn primary wide" onClick={() => setListing(missing)}><ShoppingBasket size={18} />Créer la liste de courses</button>
        : <p className="note">{listed ? 'Les ingrédients de ces repas sont déjà passés dans la liste de courses.' : 'Prévoyez des repas à partir de vos recettes : la liste de courses se remplit ensuite en un appui.'}</p>}
      {days.filter(day => day >= t || days[6] < t || meals.some(m => m.date === day)).map(day => (
        <section key={day} className={'day' + (day < t ? ' past' : '')}>
          <h2>{dayLabel(day)}{day === t && <em>Aujourd’hui</em>}</h2>
          <ul className="list meals">{SLOTS.map(([slot, label]) => {
            const here = meals.filter(m => m.date === day && m.slot === slot).sort((a, b) => a.created_at.localeCompare(b.created_at));
            return <li key={slot}><span className="slot">{label}</span><div>
              {here.map(m => <button key={m.id} className="meal" onClick={() => setEdit(m)}><b>{m.title}</b>{m.done ? <small><Check size={14} />Cuisiné</small> : <small>{m.servings} pers.</small>}</button>)}
              {!here.length && <button className="meal none" aria-label={`Prévoir ${label.toLowerCase()}, ${dayLabel(day)}`} onClick={() => setDraft({ date: day, slot })}><Plus size={16} />Prévoir</button>}
            </div></li>;
          })}</ul>
        </section>))}
      {draft && <MealSheet draft={draft} onClose={() => setDraft(null)} />}
      {edit && <MealSheet meal={edit} onClose={() => setEdit(null)} onRecipe={(r, n) => { setEdit(null); setRecipe({ r, n }); }} />}
      {recipe && <RecipeView recipe={recipe.r} servings={recipe.n} onClose={() => setRecipe(null)} />}
      {listing && <ListSheet meals={listing} onClose={() => setListing(null)} />}
    </div>
  );
}

/** Rien ne part dans la liste sans avoir été montré : on décoche ce qu'on a déjà. */
function ListSheet({ meals, onClose }: { meals: Meal[]; onClose: () => void }) {
  const { state, store, household, toast, go } = useApp();
  const needs = useMemo(() => shoppingNeeds(state.data, meals, today(), household.aisles), []); // figé à l'ouverture
  const [on, setOn] = useState(() => new Set(needs.filter(n => n.buy).map(n => n.key)));
  const chosen = needs.filter(n => on.has(n.key));
  const save = () => {
    store.mutate(...listOps(household.id, chosen, meals));
    toast(chosen.length > 1 ? `${chosen.length} articles dans la liste` : chosen.length ? '1 article dans la liste' : 'Rien à acheter');
    onClose(); if (chosen.length) go('courses');
  };
  return (
    <Sheet title="À acheter pour ces repas" onClose={onClose} footer={<button className="btn primary grow" onClick={save}>{chosen.length ? `Ajouter ${chosen.length} article${chosen.length > 1 ? 's' : ''} à la liste` : 'Tout est déjà là'}</button>}>
      <p className="muted">{meals.map(m => m.title).join(', ')}</p>
      <ul className="list">{needs.map(n => (
        <li key={n.key} className="line"><label className="check"><input type="checkbox" checked={on.has(n.key)} onChange={e => { const s = new Set(on); if (e.target.checked) s.add(n.key); else s.delete(n.key); setOn(s); }} /><span>{n.name}{n.note && <small>{n.note}</small>}</span></label><b className="num">{quantity(n.qty, n.unit)}</b></li>))}</ul>
      {!needs.length && <p className="muted">Ces recettes n’ont pas d’ingrédients. Ajoutez-les dans le carnet pour remplir la liste.</p>}
    </Sheet>
  );
}
