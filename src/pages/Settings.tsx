import { useState } from 'react';
import { Bell, Copy, LogOut, Plus, Upload } from 'lucide-react';
import { addMonths, incomeOf, monthOf, today, toCents } from '../lib/calc';
import { SUPABASE_KEY, SUPABASE_URL, supabase } from '../lib/env';
import { money, monthLabel } from '../lib/format';
import { ALERT_DAYS, alertLabel } from '../lib/kitchen';
import { planImport, type SheetExport } from '../lib/import';
import type { Member } from '../lib/types';
import { useApp } from '../ui/app';
import { usePush } from '../ui/usePush';
import { MemberSheet } from '../ui/MemberSheet';
import { Dot, Field } from '../ui/kit';

function ListEditor({ label, value, onSave }: { label: string; value: string[]; onSave: (v: string[]) => void }) {
  const [s, setS] = useState(value.join(', '));
  const next = [...new Set(s.split(',').map(x => x.trim()).filter(Boolean))];
  const changed = next.join('|') !== value.join('|');
  return (
    <Field label={label} hint="Séparez par des virgules.">
      <textarea rows={2} value={s} onChange={e => setS(e.target.value)} onBlur={() => { if (changed && next.length) onSave(next); else if (!next.length) setS(value.join(', ')); }} />
    </Field>
  );
}

export function Settings() {
  const { state, store, household, me, demo, toast, signOut } = useApp();
  const d = state.data;
  const month = monthOf(today());
  const [member, setMember] = useState<Member | 'new' | null>(null);
  const [plan, setPlan] = useState<Awaited<ReturnType<typeof planImport>> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [widget, setWidget] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [appUrl] = useState(() => location.origin + location.pathname);
  const push = usePush();
  const copy = (s: string) => navigator.clipboard.writeText(s).then(() => toast('Copié'), () => toast('Copie refusée par le navigateur'));
  const saveHousehold = (p: Partial<typeof household>) => { store.mutate({ table: 'households', type: 'upsert', rows: [{ ...household, ...p }] }); toast('Réglages enregistrés'); };
  // L'heure choisie est celle de ce téléphone.
  const saveAlert = (p: Partial<typeof household>) => saveHousehold({ ...p, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone });

  const pick = async (f?: File) => {
    if (!f) return;
    setMsg(null); setPlan(null);
    try { setPlan(await planImport(JSON.parse(await f.text()) as SheetExport, d, month)); }
    catch (e) { setMsg(e instanceof SyntaxError ? 'Ce fichier n’est pas un export JSON.' : (e as Error).message); }
  };
  const makeWidget = async () => {
    const { data, error } = await supabase!.rpc('create_widget_token', {
      p_household: household.id, p_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    if (error) { setMsg('Le code du widget n’a pas pu être créé. Vérifiez la connexion et réessayez.'); return; }
    setWidget(btoa(JSON.stringify({ u: SUPABASE_URL, k: SUPABASE_KEY, t: data, a: appUrl })));
  };
  const renew = async () => {
    const { data, error } = await supabase!.rpc('renew_invite_code', { p_household: household.id });
    if (error) toast('Le code n’a pas pu être changé'); else { setCode(data as string); void store.refresh(); }
  };
  const invite = (code ?? household.invite_code).replace(/(.{4})(?=.)/g, '$1 ');

  return (
    <div className="page narrow">
      <header className="page-head"><h1>Réglages</h1></header>
      <section className="block"><div className="block-head"><h2>Membres du foyer</h2><button className="btn" onClick={() => setMember('new')}><Plus size={16} />Ajouter</button></div>
        <ul className="list">{d.members.map(m => { const v = incomeOf(d, m.id, month); return (
          <li key={m.id}><button className="expense" onClick={() => setMember(m)}><span><b><Dot m={m} />{m.name}{m.id === me?.id ? ' (vous)' : ''}</b><small>{m.left_month && m.left_month <= month ? 'Ne participe plus' : m.user_id ? 'Compte relié' : 'Pas encore de compte relié'}</small></span><b className="num">{v === null ? 'Revenu à saisir' : money(toCents(v))}</b></button></li>); })}</ul>
      </section>

      <section className="block"><h2>Compte commun</h2>
        <label className="check">
          <input type="checkbox" checked={!!household.joint_account} onChange={e => saveHousehold({ joint_account: e.target.checked })} />
          <span>Nous avons un compte bancaire commun<small>Affiche le montant que chacun y verse, et permet de payer un achat avec ce compte.</small></span>
        </label>
      </section>

      {!demo && <section className="block"><h2>Inviter l’autre personne</h2>
        <p>Elle ouvre l’application, crée son compte, puis choisit « Rejoindre un foyer » avec ce code :</p>
        <p className="code">{invite}</p>
        <div className="actions"><button className="btn" onClick={() => copy(code ?? household.invite_code)}><Copy size={16} />Copier le code</button><button className="btn" onClick={renew}>Changer le code</button></div>
      </section>}

      {!demo && <section className="block"><h2>Notifications</h2>
        {push.status === 'unsupported' ? <p>Ce navigateur ne les propose pas. Sur Android, ouvrez Home Hub dans Chrome.</p>
          : push.status === 'denied' ? <p>Elles sont bloquées pour Home Hub. Autorisez-les dans les réglages du téléphone : Applications, Home Hub ou Chrome, Notifications.</p>
          : <p>Ce téléphone vous prévient quand l’autre personne écrit dans le fil ou ajoute une dépense.</p>}
        {push.status === 'on' ? <div className="actions"><button className="btn" onClick={push.test}><Bell size={16} />Envoyer un essai</button><button className="btn" disabled={push.busy} onClick={push.disable}>Désactiver</button></div>
          : push.status === 'off' && <button className="btn primary" disabled={push.busy} onClick={push.enable}><Bell size={16} />Activer sur ce téléphone</button>}
      </section>}

      <section className="block"><h2>Alerte du frigo</h2>
        <p>{alertLabel(household) ? `Une notification vous prévient ${alertLabel(household)} quand un produit arrive à sa date. Elle concerne tout le foyer.` : 'Aucune notification n’est envoyée quand un produit arrive à sa date.'}</p>
        <div className="two">
          <Field label="Quand"><select value={household.alert_hour === null ? '' : household.alert_days ?? 1} onChange={e => saveAlert(e.target.value === '' ? { alert_hour: null } : { alert_days: Number(e.target.value), alert_hour: household.alert_hour ?? 18 })}>
            {ALERT_DAYS.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}<option value="">Jamais</option></select></Field>
          {household.alert_hour !== null && <Field label="Heure"><select value={household.alert_hour ?? 18} onChange={e => saveAlert({ alert_hour: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{h} h</option>)}</select></Field>}
        </div>
        {household.alert_hour !== null && push.status === 'off' && <p className="field-hint">Activez aussi les notifications sur ce téléphone, juste au-dessus.</p>}
      </section>

      {!demo && <section className="block"><h2>Widget</h2>
        <p>Vos derniers échanges sur l’écran d’accueil, avec de quoi répondre ou ajouter un paiement sans passer par l’application. Il se met à jour dès qu’un message ou un paiement arrive.</p>
        <ol className="steps">
          <li><a className="link" href={import.meta.env.BASE_URL + 'home-hub-widget.apk'} download>Télécharger le widget Android</a> puis ouvrez le fichier. Android demande une fois d’autoriser l’installation. Si vous avez déjà le widget, il se met à jour et garde son code : arrêtez-vous là.</li>
          <li>Créez le code ci-dessous et copiez-le.</li>
          <li>Sur l’écran d’accueil, appui long, Widgets, Home Hub Widget. Collez le code quand il est demandé.</li>
        </ol>
        <p className="field-hint">Ce code permet de lire le fil et d’écrire à votre nom : ne le partagez pas. Chaque personne crée le sien.</p>
        {widget ? <><p className="code small">{widget}</p><div className="actions"><button className="btn primary" onClick={() => copy(widget)}><Copy size={16} />Copier le code</button></div><p className="field-hint">Il ne sera plus affiché ensuite. En créer un nouveau désactive l’ancien.</p></>
          : <button className="btn" onClick={makeWidget}>Créer le code du widget</button>}
      </section>}

      <section className="block"><h2>Listes</h2><div className="form">
        <ListEditor key={'c' + household.categories.join()} label="Catégories de dépenses" value={household.categories} onSave={categories => saveHousehold({ categories })} />
        <ListEditor key={'a' + household.aisles.join()} label="Rayons" value={household.aisles} onSave={aisles => saveHousehold({ aisles })} />
        <ListEditor key={'s' + household.stores.join()} label="Magasins" value={household.stores} onSave={stores => saveHousehold({ stores })} />
      </div></section>

      <section className="block"><h2>Importer mes données Google Sheets</h2>
        <p>Choisissez le fichier export-budget.json produit par le script ExportBudget. Rien n’est enregistré avant votre confirmation.</p>
        <label className="btn"><Upload size={16} />Choisir le fichier<input className="sr" type="file" accept="application/json,.json" onChange={e => { void pick(e.target.files?.[0]); e.target.value = ''; }} /></label>
        {msg && <p className="field-error" role="alert">{msg}</p>}
        {plan && <div className="note"><p>À importer : {Object.entries(plan.counts).map(([k, v]) => `${v} ${k}`).join(', ')}.</p>
          {plan.skipped.length > 0 && <details><summary>{plan.skipped.length} lignes incomplètes seront ignorées</summary><ul>{plan.skipped.map((s, i) => <li key={i}>{s}</li>)}</ul></details>}
          <p>Les mois qui n’ont pas été clôturés utiliseront le revenu connu le plus proche. Vérifiez-les dans le bilan.</p>
          <button className="btn primary" onClick={() => { store.mutate(...plan.ops); setPlan(null); toast('Import lancé'); }}>Importer</button></div>}
      </section>
      {!demo && <button className="btn" onClick={signOut}><LogOut size={16} />Se déconnecter</button>}
      {member && <MemberSheet member={member === 'new' ? undefined : member} month={month} next={addMonths(month, 1)} nextLabel={monthLabel(addMonths(month, 1)).toLowerCase()} onClose={() => setMember(null)} />}
    </div>
  );
}
