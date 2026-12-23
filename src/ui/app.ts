import { createContext, useContext } from 'react';
import type { Store, State } from '../lib/store';
import type { Expense, Household, Id, Member, Month } from '../lib/types';

export type Page = 'accueil' | 'fil' | 'depenses' | 'courses' | 'repas' | 'recettes' | 'frigo' | 'cartes' | 'bilan' | 'reglages';
export interface AddPreset {
  description?: string; category?: string; kind?: 'common' | 'personal';
  amount?: number; paid_by?: Id | null; for_member?: Id | null; date?: string;
}
export interface AppCtx {
  store: Store; state: State; household: Household; me: Member | null; userId: Id; demo: boolean;
  month: Month; setMonth: (m: Month) => void; page: Page; go: (p: Page) => void;
  /** Sans précision : saisie rapide. Avec : formulaire complet prérempli. */
  addExpense: (preset?: AddPreset) => void;
  toast: (s: string, undo?: () => void) => void;
  /** Dépense à laquelle on répond dans le fil */
  replyTo: Expense | null; discuss: (e: Expense | null) => void;
  signOut: () => void;
}
export const Ctx = createContext<AppCtx | null>(null);
export const useApp = () => useContext(Ctx)!;
