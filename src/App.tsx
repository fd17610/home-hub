import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { CloudOff, CreditCard, House, Plus, ReceiptText, Scale, Settings as Gear, ShoppingBasket } from 'lucide-react';
import { monthOf, today } from './lib/calc';
import { DEMO_HOUSEHOLD, DemoBackend, demoData } from './lib/demo';
import { supabase } from './lib/env';
import { Store, SupabaseBackend, useStore } from './lib/store';
import { Balance } from './pages/Balance';
import { Cards } from './pages/Cards';
import { Expenses } from './pages/Expenses';
import { Home } from './pages/Home';
import { Settings } from './pages/Settings';
import { Shopping } from './pages/Shopping';
import { Auth, NewPassword, Onboarding } from './pages/Welcome';
import { Ctx, type AddPreset, type Page } from './ui/app';
import { ExpenseSheet } from './ui/ExpenseSheet';

const NAV = [
  { p: 'accueil', l: 'Accueil', I: House }, { p: 'depenses', l: 'Dépenses', I: ReceiptText },
  { p: 'courses', l: 'Courses', I: ShoppingBasket }, { p: 'cartes', l: 'Cartes', I: CreditCard },
  { p: 'bilan', l: 'Bilan', I: Scale }, { p: 'reglages', l: 'Réglages', I: Gear },
] as const;
const pageFromHash = (): Page => NAV.find(n => '#' + n.p === location.hash)?.p ?? 'accueil';

function Shell({ store, userId, demo, signOut }: { store: Store; userId: string; demo: boolean; signOut: () => void }) {
  const state = useStore(store);
  const [page, setPage] = useState<Page>(pageFromHash);
  const [month, setMonth] = useState(() => monthOf(today()));
  // Ouvert depuis le widget ou le raccourci de l'icône : saisie immédiate.
  const [adding, setAdding] = useState<AddPreset | null>(() => {
    const a = new URLSearchParams(location.search).get('action');
    return a === 'commun' ? { kind: 'common' } : a === 'individuel' ? { kind: 'personal' } : null;
  });
  const [toastMsg, setToast] = useState<string | null>(null);
  useEffect(() => { if (location.search) history.replaceState(null, '', location.pathname + location.hash); }, []);
  useEffect(() => { const f = () => { setPage(pageFromHash()); window.scrollTo(0, 0); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  useEffect(() => { if (!toastMsg) return; const t = setTimeout(() => setToast(null), 2600); return () => clearTimeout(t); }, [toastMsg]);
  const go = useCallback((p: Page) => { location.hash = p; }, []);
  const household = state.data.households[0];
  if (!state.ready || !household) return <p className="loading" role="status">{state.online ? 'Chargement de vos comptes' : 'Pas de connexion. Vos comptes s’afficheront dès le retour du réseau.'}</p>;
  const me = state.data.members.find(m => m.user_id === userId) ?? null;
  const todo = state.data.shopping_items.filter(i => !i.archived && !i.checked).length;
  const P = { accueil: Home, depenses: Expenses, courses: Shopping, cartes: Cards, bilan: Balance, reglages: Settings }[page];
  return (
    <Ctx.Provider value={{ store, state, household, me, userId, demo, month, setMonth, page, go, addExpense: p => setAdding(p ?? {}), toast: setToast, signOut }}>
      <div className="app">
        <nav className="nav" aria-label="Navigation">
          <p className="brand">Home Hub</p>
          {NAV.map(({ p, l, I }) => (
            <a key={p} href={'#' + p} className={'nav-' + p} aria-current={page === p ? 'page' : undefined}><I size={22} strokeWidth={1.8} /><span>{l}</span>{p === 'courses' && todo > 0 && <em>{todo}</em>}</a>
          ))}
          <button className="add" onClick={() => setAdding({})}><Plus size={24} /><span>Ajouter</span></button>
        </nav>
        <main>
          <div className="topbar">
            <span className="brand">Home Hub</span>
            <a className="icon-btn" href="#bilan" aria-label="Bilan"><Scale size={20} /></a><a className="icon-btn" href="#reglages" aria-label="Réglages"><Gear size={20} /></a>
          </div>
          {demo && <p className="banner">Démonstration avec des données fictives. Rien n’est envoyé.</p>}
          {!demo && (!state.online || state.pending > 0) && <p className="banner" role="status"><CloudOff size={16} />{state.online ? 'Enregistrement en cours' : state.pending ? `Hors ligne. ${state.pending} modification${state.pending > 1 ? 's' : ''} en attente d’envoi.` : 'Hors ligne. Vous voyez les dernières données reçues.'}</p>}
          {state.error && <p className="banner bad" role="alert">{state.error}<button className="link" onClick={store.clearError}>Fermer</button></p>}
          <P key={page} />
        </main>
        {adding && <ExpenseSheet preset={adding} onClose={() => setAdding(null)} />}
        <div className="toast" role="status" data-on={!!toastMsg}>{toastMsg}</div>
      </div>
    </Ctx.Provider>
  );
}

function Demo() {
  const store = useMemo(() => { const d = demoData(); return new Store(new DemoBackend(d), DEMO_HOUSEHOLD, 'demo', d); }, []);
  useEffect(() => { void store.flush(); }, [store]);
  return <Shell store={store} userId="demo" demo signOut={() => {}} />;
}

const HH_KEY = (u: string) => `homehub:${u}:foyer`;
function Connected({ user }: { user: User }) {
  const sb = supabase!;
  // Foyer déjà connu sur cet appareil : on ouvre sans attendre le réseau.
  const [hh, setHh] = useState<string | null>(() => localStorage.getItem(HH_KEY(user.id)));
  const [onboard, setOnboard] = useState<{ household: string | null } | null>(null);
  const [offline, setOffline] = useState(false);
  const ready = useCallback((id: string) => { localStorage.setItem(HH_KEY(user.id), id); setOnboard(null); setHh(id); }, [user.id]);
  const check = useCallback(async () => {
    const a = await sb.from('household_users').select('household_id').order('created_at').limit(1);
    if (a.error) { setOffline(true); return; }
    setOffline(false);
    const id = (a.data[0]?.household_id as string) ?? null;
    if (!id) { localStorage.removeItem(HH_KEY(user.id)); setHh(null); setOnboard({ household: null }); return; }
    const m = await sb.from('members').select('id').eq('household_id', id).eq('user_id', user.id);
    if (m.error) { setOffline(true); return; }
    if (m.data.length) ready(id); else setOnboard({ household: id });
  }, [sb, user.id, ready]);
  useEffect(() => { void check(); window.addEventListener('online', check); return () => window.removeEventListener('online', check); }, [check]);
  const store = useMemo(() => (hh ? new Store(new SupabaseBackend(sb), hh, user.id) : null), [hh, sb, user.id]);
  useEffect(() => { store?.start(); return () => store?.stop(); }, [store]);
  const signOut = async () => {
    if (store && store.get().pending && !confirm('Des modifications ne sont pas encore envoyées et seront perdues. Se déconnecter ?')) return;
    store?.forget(); localStorage.removeItem(HH_KEY(user.id));
    await sb.auth.signOut({ scope: 'local' });
  };
  if (onboard) return <Onboarding sb={sb} user={user} household={onboard.household} onReady={ready} signOut={signOut} />;
  if (!store) return <p className="loading" role="status">{offline ? 'Pas de connexion. Vérifiez le réseau.' : 'Chargement'}</p>;
  return <Shell store={store} userId={user.id} demo={false} signOut={signOut} />;
}

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [recovery, setRecovery] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((ev, s) => {
      if (ev === 'PASSWORD_RECOVERY') setRecovery(true);
      setUser(old => (old && s?.user?.id === old.id ? old : s?.user ?? null));
    });
    return () => data.subscription.unsubscribe();
  }, []);
  if (!supabase) return <Demo />;
  if (user === undefined) return <p className="loading" role="status">Chargement</p>;
  if (!user) return <Auth sb={supabase} />;
  if (recovery) return <NewPassword sb={supabase} onDone={() => setRecovery(false)} />;
  return <Connected key={user.id} user={user} />;
}
