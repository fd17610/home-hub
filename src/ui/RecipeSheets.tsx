import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BookmarkPlus, CalendarPlus, Link, Pencil } from 'lucide-react';
import { today } from '../lib/calc';
import { isBase } from '../lib/baseRecipes';
import { ingredientLine, parseIngredients, quantity, scale, usable } from '../lib/kitchen';
import { findLink, importRecipe } from '../lib/recipeLink';
import type { Recipe } from '../lib/types';
import { useApp } from './app';
import { DeleteButton, Field, Sheet, Stepper } from './kit';

export function RecipeView({ recipe, servings: first, onEdit, onPlan, onClose }: { recipe: Recipe; servings?: number; onEdit?: () => void; onPlan?: (servings: number) => void; onClose: () => void }) {
  const { state, store, household, toast } = useApp();
  const [n, setN] = useState(first ?? recipe.servings);
  const t = today();
  const stock = state.data.stock_items.filter(s => (!s.expires || s.expires >= t) && s.qty !== 0);
  const keep = () => {
    store.mutate({ table: 'recipes', type: 'upsert', rows: [{ ...recipe, id: crypto.randomUUID(), household_id: household.id, created_at: new Date().toISOString() }] });
    toast('Recette ajoutée au carnet'); onClose();
  };
  return (
    <Sheet title={recipe.name} onClose={onClose} footer={(onEdit || onPlan) && <>
      {isBase(recipe) && <button className="btn" onClick={keep}><BookmarkPlus size={18} />Garder</button>}
      {onEdit && <button className="btn" onClick={onEdit}><Pencil size={18} />Modifier</button>}
      {onPlan && <button className="btn primary grow" onClick={() => onPlan(n)}><CalendarPlus size={18} />Prévoir ce repas</button>}</>}>
      <Stepper label="Quantités pour" value={n} onChange={setN} />
      {recipe.ingredients.length > 0 && <ul className="list ingredients">{recipe.ingredients.map((i, k) => {
        const s = scale(i, recipe.servings, n);
        return <li key={k}><span>{i.name}{stock.some(x => usable(x.name, i.name)) && <small>En réserve</small>}</span><b className="num">{quantity(s.qty, s.unit)}</b></li>;
      })}</ul>}
      {recipe.steps && <p className="prose">{recipe.steps.split(/(https?:\/\/\S+)/).map((s, k) => (k % 2 ? <a key={k} href={s} target="_blank" rel="noopener noreferrer">{s.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]}</a> : s))}</p>}
    </Sheet>
  );
}

export function RecipeForm({ recipe, link: first, onClose, onSaved }: { recipe?: Recipe; /** lien reçu par le partage du téléphone */ link?: string | null; onClose: () => void; onSaved?: (r: Recipe) => void }) {
  const { state, store, household, toast } = useApp();
  const [name, setName] = useState(recipe?.name ?? '');
  const [servings, setServings] = useState(recipe?.servings ?? 4);
  const [text, setText] = useState(recipe?.ingredients.map(ingredientLine).join('\n') ?? '');
  const [steps, setSteps] = useState(recipe?.steps ?? '');
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState(first ?? '');
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<{ ok: boolean; text: string } | null>(null);
  const asked = useRef('');
  const load = async (raw: string) => {
    const url = findLink(raw) ?? (/^[\w-]+(\.[\w-]+)+\//.test(raw.trim()) ? 'https://' + raw.trim() : null);
    if (!url) { setInfo({ ok: false, text: 'Collez l’adresse complète de la recette, qui commence par https://' }); return; }
    if (asked.current === url) return;
    asked.current = url; setBusy(true); setInfo(null);
    try {
      const r = await importRecipe(url);
      if (asked.current !== url) return;
      setName(r.name); setText(r.ingredients.join('\n')); setSteps([r.steps, `Source : ${url}`].filter(Boolean).join('\n\n'));
      if (r.servings) setServings(r.servings);
      setError(null);
      setInfo({ ok: true, text: r.servings ? 'Recette lue. Vérifiez-la, puis enregistrez.' : 'Recette lue. Vérifiez-la et indiquez le nombre de personnes, que le site ne donne pas.' });
    } catch (e) {
      if (asked.current !== url) return;
      setInfo({ ok: false, text: (e as Error).message });
      asked.current = '';
    }
    setBusy(false);
  };
  useEffect(() => { if (first) void load(first); }, []);
  const list = parseIngredients(text);
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError('Donnez un nom à la recette.'); return; }
    if (list.length > 100) { setError('100 ingrédients au maximum.'); return; }
    const r: Recipe = { id: recipe?.id ?? crypto.randomUUID(), household_id: household.id, name: name.trim(), servings, ingredients: list, steps: steps.trim(), created_at: recipe?.created_at ?? new Date().toISOString() };
    store.mutate({ table: 'recipes', type: 'upsert', rows: [r] });
    // Le planning garde une copie du nom, utile si la recette est supprimée un jour.
    const meals = recipe && recipe.name !== r.name ? state.data.meals.filter(m => m.recipe_id === r.id) : [];
    if (meals.length) store.mutate({ table: 'meals', type: 'upsert', rows: meals.map(m => ({ ...m, title: r.name })) });
    toast('Recette enregistrée'); (onSaved ?? onClose)(r);
  };
  const remove = () => {
    const meals = state.data.meals.filter(m => m.recipe_id === recipe!.id);
    if (meals.length) store.mutate({ table: 'meals', type: 'upsert', rows: meals.map(m => ({ ...m, recipe_id: null })) });
    store.mutate({ table: 'recipes', type: 'delete', match: { id: recipe!.id } });
    toast('Recette supprimée'); onClose();
  };
  return (
    <Sheet title={recipe ? 'Modifier la recette' : 'Nouvelle recette'} onClose={onClose} footer={<>
      {recipe && <DeleteButton label="Supprimer" onConfirm={remove} />}
      <button form="f-recipe" className="btn primary grow">Enregistrer la recette</button></>}>
      <form id="f-recipe" className="form" onSubmit={save}>
        {!recipe && <div className="field">
          <Field label="Lien d’une recette (facultatif)"><input type="url" inputMode="url" value={link} maxLength={2000} autoComplete="off" placeholder="https://…" onChange={e => setLink(e.target.value)}
            onPaste={e => { const t = e.clipboardData.getData('text'); if (findLink(t)) { e.preventDefault(); setLink(findLink(t)!); void load(t); } }}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void load(link); } }} /></Field>
          <button type="button" className="btn" disabled={busy || !link.trim()} onClick={() => void load(link)}><Link size={18} />{busy ? 'Lecture de la page…' : 'Remplir avec ce lien'}</button>
          {info && <p className={info.ok ? 'note' : 'field-error'} role={info.ok ? 'status' : 'alert'}>{info.text}</p>}
        </div>}
        <Field label="Nom" error={error}><input value={name} maxLength={120} autoComplete="off" placeholder="Quiche lorraine" onChange={e => { setName(e.target.value); setError(null); }} /></Field>
        <div className="field"><span className="field-label">Pour</span><Stepper label="Nombre de personnes" value={servings} onChange={setServings} /></div>
        <Field label="Ingrédients" hint="Un par ligne. Vous pouvez aussi coller la liste d’un site.">
          <textarea rows={6} value={text} placeholder={'200 g de lardons\n3 œufs\n20 cl de crème\nsel, poivre'} onChange={e => setText(e.target.value)} /></Field>
        {list.length > 0 && <ul className="preview" aria-label="Ingrédients compris">{list.map((i, k) => <li key={k} className="row"><span>{i.name}</span><b className="num">{quantity(i.qty, i.unit) || 'au goût'}</b></li>)}</ul>}
        <Field label="Préparation (facultatif)"><textarea rows={5} value={steps} maxLength={10000} onChange={e => setSteps(e.target.value)} /></Field>
      </form>
    </Sheet>
  );
}
