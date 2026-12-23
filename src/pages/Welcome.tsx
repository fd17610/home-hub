import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { Member } from '../lib/types';
import logo from '../logo.webp';
import { COLORS } from '../ui/MemberSheet';
import { Choice, Field } from '../ui/kit';

const Frame = ({ title, children }: { title: string; children: ReactNode }) => (
  <main className="welcome"><div><img className="logo-full" src={logo} width={132} height={132} alt="Home Hub" /><h1>{title}</h1>{children}</div></main>
);
const message = (m: string) =>
  /invalid login/i.test(m) ? 'Adresse ou mot de passe incorrect.'
  : /not confirmed/i.test(m) ? 'Confirmez d’abord votre adresse avec le lien reçu par e-mail.'
  : /already registered/i.test(m) ? 'Cette adresse a déjà un compte. Connectez-vous.'
  : /password/i.test(m) ? 'Mot de passe refusé. Choisissez-en un plus long.'
  : /not authorized/i.test(m) ? 'Supabase n’envoie pas d’e-mail à cette adresse. La personne qui gère Home Hub doit créer ce compte dans Supabase (voir le README).'
  : /rate limit/i.test(m) ? 'Trop d’essais. Patientez quelques minutes.'
  : /fetch|network/i.test(m) ? 'Pas de connexion. Vérifiez le réseau et réessayez.' : m;

export function Auth({ sb }: { sb: SupabaseClient }) {
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>('in');
  const [email, setEmail] = useState(''), [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<string | null>(null);
  const go = (m: typeof mode) => { setMode(m); setMsg(null); };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    const redirectTo = location.origin + location.pathname;
    const { data, error } = mode === 'in' ? await sb.auth.signInWithPassword({ email, password: pw })
      : mode === 'up' ? await sb.auth.signUp({ email, password: pw, options: { emailRedirectTo: redirectTo } })
      : await sb.auth.resetPasswordForEmail(email, { redirectTo });
    setBusy(false);
    if (error) setMsg(message(error.message));
    else if (mode === 'reset') setMsg('Si un compte existe pour cette adresse, un lien vient d’être envoyé.');
    else if (mode === 'up' && data && 'session' in data && !data.session) setMsg('Compte créé. Ouvrez le lien reçu par e-mail, puis revenez vous connecter.');
  };
  return (
    <Frame title={mode === 'in' ? 'Se connecter' : mode === 'up' ? 'Créer un compte' : 'Mot de passe oublié'}>
      <form className="form" onSubmit={submit}>
        <Field label="Adresse e-mail"><input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></Field>
        {mode !== 'reset' && <Field label="Mot de passe" hint={mode === 'up' ? '10 caractères au minimum.' : undefined}><input type="password" required minLength={mode === 'up' ? 10 : 1} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={pw} onChange={e => setPw(e.target.value)} /></Field>}
        {msg && <p className="note" role="status">{msg}</p>}
        <button className="btn primary" disabled={busy}>{mode === 'in' ? 'Se connecter' : mode === 'up' ? 'Créer le compte' : 'Recevoir un lien'}</button>
      </form>
      <div className="actions">
        {mode !== 'up' && <button className="link" onClick={() => go('up')}>Créer un compte</button>}
        {mode !== 'in' && <button className="link" onClick={() => go('in')}>Se connecter</button>}
        {mode === 'in' && <button className="link" onClick={() => go('reset')}>Mot de passe oublié</button>}
      </div>
    </Frame>
  );
}

export function NewPassword({ sb, onDone }: { sb: SupabaseClient; onDone: () => void }) {
  const [pw, setPw] = useState(''), [msg, setMsg] = useState<string | null>(null);
  return <Frame title="Nouveau mot de passe"><form className="form" onSubmit={async e => { e.preventDefault(); const { error } = await sb.auth.updateUser({ password: pw }); if (error) setMsg(message(error.message)); else onDone(); }}>
    <Field label="Mot de passe" hint="10 caractères au minimum."><input type="password" required minLength={10} autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></Field>
    {msg && <p className="note" role="alert">{msg}</p>}<button className="btn primary">Enregistrer</button></form></Frame>;
}

/** Première connexion : créer ou rejoindre un foyer, puis dire qui l'on est. */
export function Onboarding({ sb, user, household, onReady, signOut }: { sb: SupabaseClient; user: User; household: string | null; onReady: (hh: string) => void; signOut: () => void }) {
  const [hh, setHh] = useState(household);
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [text, setText] = useState('');
  const [free, setFree] = useState<Member[]>([]);
  const [who, setWho] = useState('');
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<string | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!hh) return;
    void sb.from('members').select('*').eq('household_id', hh).is('user_id', null).then(({ data }) => { const f = (data ?? []) as Member[]; setFree(f); setWho(f[0]?.id ?? ''); });
  }, [hh, sb]);

  const first = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    const { data, error } = mode === 'create' ? await sb.rpc('create_household', { p_name: text }) : await sb.rpc('join_household', { p_code: text });
    setBusy(false);
    if (error) setMsg(message(error.message)); else setHh(data as string);
  };
  const second = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    const { error } = who ? await sb.from('members').update({ user_id: user.id }).eq('id', who)
      : await sb.from('members').insert({ household_id: hh, user_id: user.id, name: name.trim(), color: mode === 'join' ? COLORS[1].value : COLORS[0].value });
    setBusy(false);
    if (error) setMsg(message(error.message)); else onReady(hh!);
  };
  if (!hh) return (
    <Frame title="Votre foyer">
      <form className="form" onSubmit={first}>
        <Choice label="Première utilisation" value={mode} onChange={m => { setMode(m); setText(''); setMsg(null); }} options={[{ value: 'create', label: 'Créer un foyer' }, { value: 'join', label: 'Rejoindre un foyer' }]} />
        <Field label={mode === 'create' ? 'Nom du foyer' : 'Code d’invitation'} hint={mode === 'join' ? 'Il se trouve dans les réglages de la personne qui a créé le foyer.' : undefined}><input required maxLength={80} value={text} autoComplete="off" onChange={e => setText(e.target.value)} /></Field>
        {msg && <p className="note" role="alert">{msg}</p>}
        <button className="btn primary" disabled={busy}>{mode === 'create' ? 'Créer le foyer' : 'Rejoindre le foyer'}</button>
      </form><div className="actions"><button className="link" onClick={signOut}>Se déconnecter</button></div>
    </Frame>);
  return (
    <Frame title="Qui êtes-vous ?">
      <form className="form" onSubmit={second}>
        {free.length > 0 && <Choice label="Votre profil" value={who} onChange={setWho} options={[...free.map(m => ({ value: m.id, label: m.name, color: m.color })), { value: '', label: 'Quelqu’un d’autre' }]} />}
        {!who && <Field label="Votre prénom"><input required maxLength={60} value={name} autoComplete="given-name" onChange={e => setName(e.target.value)} /></Field>}
        {msg && <p className="note" role="alert">{msg}</p>}
        <button className="btn primary" disabled={busy}>Continuer</button>
      </form>
    </Frame>);
}
