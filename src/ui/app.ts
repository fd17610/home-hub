import { createContext, useContext } from 'react';
import type { Store, State } from '../lib/store';
import type { Household, Id, Member, Month } from '../lib/types';

export type Page = 'accueil' | 'depenses' | 'courses' | 'cartes' | 'bilan' | 'reglages';
export interface AddPreset { description?: string; category?: string; kind?: 'common' | 'personal' }
export interface AppCtx {
  store: Store; state: State; household: Household; me: Member | null; userId: Id; demo: boolean;
  month: Month; setMonth: (m: Month) => void; page: Page; go: (p: Page) => void;
  addExpense: (preset?: AddPreset) => void; toast: (s: string) => void; signOut: () => void;
}
export const Ctx = createContext<AppCtx | null>(null);
export const useApp = () => useContext(Ctx)!;
