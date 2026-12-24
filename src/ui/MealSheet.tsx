import { useMemo, useState, type FormEvent } from 'react';
import { BookOpen, Check, Undo2 } from 'lucide-react';
import { today } from '../lib/calc';
import { BASE_RECIPES, isBase } from '../lib/baseRecipes';
import { cookOps, mealIdeas, productKey } from '../lib/kitchen';
import type { Meal, Recipe, Slot } from '../lib/types';
import { useApp } from './app';
import { Choice, DeleteButton, Field, Sheet, Stepper } from './kit';

export type MealDraft = { date: string; slot: Slot; recipe?: Recipe; servings?: number };

export function MealSheet({ meal, draft, onClose, onRecipe }: { meal?: Meal; draft?: MealDraft; onClose: () => void; onRecipe?: (r: Recipe, servings: number) => void }) {
  const { state, store, household, toast } = useApp();
  const d = state.data;
  const [date, setDate] = useState(meal?.date ?? draft!.date);
  const [slot, setSlot] = useState<Slot>(meal?.slot ?? draft!.slot);
  const [title, setTitle] = useState(meal?.title ?? draft?.recipe?.name ?? '');
  const [recipeId, setRecipeId] = useState(meal?.recipe_id ?? draft?.recipe?.id ?? null);
  const [servings, setServings] = useState(meal?.servings ?? draft?.servings ?? Math.max(1, d.members.filter(m => !m.left_month).length));
  const [error, setError] = useState<string | null>(null);
  const recipe = d.recipes.find(r => r.id === recipeId) ?? BASE_RECIPES.find(r => r.id === recipeId);
  const q = productKey(title);
  const options = recipe ? [] : d.recipes.filter(r => !q || productKey(r.name).includes(q)).sort((a, b) => a.name.localeCompare(b.name, 'fr')).slice(0, 8);
  const ideas = useMemo(() => (meal ? [] : mealIdeas(d, BASE_RECIPES, servings, today()).slice(0, 5)), [d, meal, servings]);
  const save = (e: FormEvent) => {
    e.preventDefault();
    const name = title.trim();
    if (!name) { setError('Choisissez une recette ou écrivez le repas.'); return; }
    if (!date) { setError('Choisissez un jour.'); return; }
    let found = recipe ?? d.recipes.find(r => productKey(r.name) === productKey(name));
    // Une recette proposée par l'application entre dans le carnet au moment où on la prévoit.
    if (found && isBase(found)) {
      found = { ...found, id: crypto.randomUUID(), household_id: household.id, created_at: new Date().toISOString() };
      store.mutate({ table: 'recipes', type: 'upsert', rows: [found] });
    }
    const same = meal && meal.recipe_id === (found?.id ?? null);
    store.mutate({ table: 'meals', type: 'upsert', rows: [{ id: meal?.id ?? crypto.randomUUID(), household_id: household.id, date, slot, recipe_id: found?.id ?? null, title: found?.name ?? name, servings, listed: same ? meal.listed : 0, done: same ? meal.done : false, created_at: meal?.created_at ?? new Date().toISOString() }] });
    toast(meal ? 'Repas modifié' : 'Repas prévu'); onClose();
  };
  const cook = () => {
    const { ops, undo, used } = cookOps(d, meal!);
    store.mutate(...ops);
    toast(used ? 'Cuisiné, réserves mises à jour' : 'Cuisiné', () => store.mutate(...undo)); onClose();
  };
  return (
    <Sheet title={meal ? 'Modifier le repas' : 'Prévoir un repas'} onClose={onClose} footer={<>
      {meal && <DeleteButton label="Supprimer" onConfirm={() => { store.mutate({ table: 'meals', type: 'delete', match: { id: meal.id } }); toast('Repas supprimé'); onClose(); }} />}
      <button form="f-meal" className="btn primary grow">{meal ? 'Enregistrer' : 'Prévoir ce repas'}</button></>}>
      {meal && recipe && <div className="two">
        <button type="button" className="btn" onClick={() => onRecipe?.(recipe, meal.servings)}><BookOpen size={18} />Voir la recette</button>
        {meal.done ? <button type="button" className="btn" onClick={() => { store.mutate({ table: 'meals', type: 'upsert', rows: [{ ...meal, done: false }] }); onClose(); }}><Undo2 size={18} />Pas encore cuisiné</button>
          : <button type="button" className="btn" onClick={cook}><Check size={18} />C’est cuisiné</button>}
      </div>}
      <form id="f-meal" className="form" onSubmit={save}>
        <div className="field">
          <Field label="Repas" error={error}><input data-autofocus={!meal && !draft?.recipe || undefined} value={title} maxLength={120} autoComplete="off" placeholder="Recette, restes, restaurant…" onChange={e => { setTitle(e.target.value); setRecipeId(null); setError(null); }} /></Field>
          {!title && ideas.length > 0 && <div className="field"><span className="field-hint">Avec ce que vous avez :</span><div className="chips" role="group" aria-label="Idées selon vos réserves">{ideas.map(({ recipe: r }) => <button type="button" key={r.id} className="chip" onClick={() => { setTitle(r.name); setRecipeId(r.id); setError(null); }}>{r.name}</button>)}</div></div>}
          {options.length > 0 && <div className="field">{!title && ideas.length > 0 && <span className="field-hint">Dans votre carnet :</span>}<div className="chips" role="group" aria-label="Vos recettes">{options.map(r => <button type="button" key={r.id} className="chip" onClick={() => { setTitle(r.name); setRecipeId(r.id); setError(null); }}>{r.name}</button>)}</div></div>}
          {!d.recipes.length && !ideas.length && <span className="field-hint">Les recettes de votre carnet apparaîtront ici.</span>}
        </div>
        <div className="two">
          <Field label="Jour"><input type="date" required value={date} onChange={e => setDate(e.target.value)} /></Field>
          <Choice label="Moment" value={slot} options={[{ value: 'midi', label: 'Midi' }, { value: 'soir', label: 'Soir' }]} onChange={setSlot} />
        </div>
        <Stepper label="Nombre de personnes" value={servings} onChange={setServings} />
      </form>
    </Sheet>
  );
}
