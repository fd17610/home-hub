import { supabase } from './env';

export interface ImportedRecipe { name: string; servings: number | null; ingredients: string[]; steps: string }

/** Première adresse web trouvée : le partage d'Android l'envoie souvent au milieu d'un texte. */
export const findLink = (s: string): string | null => /https?:\/\/[^\s<>"]+/i.exec(s)?.[0].replace(/[).,;!]+$/, '') ?? null;

const WHY: Record<string, string> = {
  adresse: 'Ce lien n’est pas une adresse de site. Copiez-le depuis la barre d’adresse du navigateur.',
  site: 'Ce site ne se laisse pas lire. Copiez plutôt sa liste d’ingrédients et collez-la ci-dessous.',
  recette: 'Aucune recette trouvée à cette adresse. Ouvrez la page de la recette elle-même, ou collez ses ingrédients ci-dessous.',
};
export async function importRecipe(url: string): Promise<ImportedRecipe> {
  if (!supabase) throw new Error('L’import par lien ne fonctionne pas dans la démonstration.');
  const { data, error } = await supabase.functions.invoke<{ recipe?: ImportedRecipe; error?: string }>('recette', { body: { url } });
  if (error || !data) throw new Error(navigator.onLine ? 'L’import n’a pas répondu. Réessayez dans un instant.' : 'Pas de connexion. L’import par lien a besoin du réseau.');
  if (!data.recipe) throw new Error(WHY[data.error ?? ''] ?? WHY.site);
  return data.recipe;
}

/** Lien reçu par « Partager > Home Hub » : gardé jusqu'à l'ouverture du formulaire. */
let shared: string | null = null;
export function readShared() {
  const q = new URLSearchParams(location.search);
  shared = findLink([q.get('lien'), q.get('texte'), q.get('titre')].filter(Boolean).join(' '));
  if (shared) history.replaceState(null, '', location.pathname + '#recettes');
}
export const sharedLink = () => shared;
export const clearShared = () => { shared = null; };
