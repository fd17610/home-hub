import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowUp, Bell, MessageSquare, ShoppingBasket, X } from 'lucide-react';
import { suggestions, toCents, today } from '../lib/calc';
import { dayLabel, money } from '../lib/format';
import { looksLikeExpense, parseQuick, toItems } from '../lib/quick';
import type { Expense, Message, ShoppingItem } from '../lib/types';
import { useApp } from '../ui/app';
import { ExpenseSheet } from '../ui/ExpenseSheet';
import { useAddDraft } from '../ui/QuickSheet';
import { usePush } from '../ui/usePush';
import { DeleteButton, Dot, Empty, Sheet } from '../ui/kit';

type Entry = { at: number; m?: Message; e?: Expense };
const localDay = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const hour = (t: number) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const ASKS = /\b(?:manque|faut|acheter?|racheter?|prends?|prendre|ramener?|rapporter?|plus de|plus d['’])/i;

export function Feed() {
  const { state, store, household, me, toast, replyTo, discuss, demo } = useApp();
  const d = state.data;
  const add = useAddDraft();
  const push = usePush();
  const [text, setText] = useState('');
  const [asMessage, setAsMessage] = useState(false);
  const [limit, setLimit] = useState(60);
  const [open, setOpen] = useState<Message | null>(null);
  const [edit, setEdit] = useState<Expense | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const member = (id: string | null) => d.members.find(m => m.id === id);
  const label = (e: Expense) => `${e.description || e.category}, ${money(toCents(e.amount))}`;

  const all = useMemo<Entry[]>(() => [
    ...d.messages.map(m => ({ at: Date.parse(m.created_at), m })),
    ...d.expenses.map(e => ({ at: Date.parse(e.created_at), e })),
  ].sort((a, b) => a.at - b.at), [d.messages, d.expenses]);
  const entries = all.slice(-limit);
  const last = entries.at(-1);
  const lastId = last?.m?.id ?? last?.e?.id;
  // S'ouvre sur les derniers échanges, et y revient à chaque nouveau.
  useLayoutEffect(() => { window.scrollTo(0, document.documentElement.scrollHeight); }, [lastId]);
  useEffect(() => { if (replyTo) field.current?.focus(); return () => { if (replyTo) discuss(null); }; }, [replyTo]); // eslint-disable-line

  const read = useMemo(() => parseQuick(text, d, me, today()), [text, d, me]);
  const draft = !replyTo && !asMessage && looksLikeExpense(text, read) ? read : null;
  const send = (e?: FormEvent) => {
    e?.preventDefault();
    const body = text.trim();
    if (!body || !me) return;
    if (draft) { if (!add(draft)) return; }
    else store.mutate({ table: 'messages', type: 'upsert', rows: [{ id: crypto.randomUUID(), household_id: household.id, author: me.id, body, expense_id: replyTo?.id ?? null, created_at: new Date().toISOString() }] });
    setText(''); setAsMessage(false); discuss(null); field.current?.focus();
  };
  const toShopping = (names: string[]) => {
    const rows = names.map((name): ShoppingItem => {
      const known = suggestions(d, name).find(s => s.name.toLowerCase() === name.toLowerCase());
      return {
        id: crypto.randomUUID(), household_id: household.id, name: known?.name ?? name, aisle: known?.aisle ?? (household.aisles.includes('Autres') ? 'Autres' : household.aisles[0] ?? 'Autres'),
        store: known?.store ?? 'Tous', checked: false, archived: false, created_at: new Date().toISOString(),
      };
    });
    store.mutate({ table: 'shopping_items', type: 'upsert', rows });
    toast(names.length > 1 ? `${names.length} articles ajoutés aux courses` : `${names[0]} ajouté aux courses`,
      () => store.mutate(...rows.map(r => ({ table: 'shopping_items' as const, type: 'delete' as const, match: { id: r.id } }))));
    setOpen(null);
  };
  const itemsOf = (m: Message) => (m.body.length <= 160 ? toItems(m.body).slice(0, 12) : []);

  let day = '';
  return (
    <div className="page narrow feed">
      <header className="page-head"><h1>Fil</h1></header>
      {!demo && push.status === 'off' && <div className="note feed-push"><p>Soyez prévenu quand l’autre personne écrit ou ajoute une dépense.</p><button className="btn" disabled={push.busy} onClick={push.enable}><Bell size={16} />Activer les notifications</button></div>}
      {all.length > entries.length && <button className="link" onClick={() => setLimit(limit + 100)}>Voir plus ancien</button>}
      {!entries.length && <Empty title="Rien pour l’instant"><p className="muted">Écrivez un message, ou « Leclerc 42,50 » pour ajouter une dépense.</p></Empty>}
      <ol className="thread">
        {entries.map(({ at, m, e }) => {
          const k = localDay(at), sep = k !== day; day = k;
          const about = m?.expense_id ? d.expenses.find(x => x.id === m.expense_id) : undefined;
          const mine = m && m.author === me?.id;
          const by = m && member(m.author);
          return (
            <li key={m?.id ?? e!.id}>
              {sep && <h2 className="thread-day">{k === today() ? 'Aujourd’hui' : dayLabel(k)}</h2>}
              {e && <div className="thread-expense">
                <button className="expense" onClick={() => setEdit(e)}>
                  <span><b>{e.description || e.category}</b><small>{e.kind === 'common' ? 'Commune' : `Pour ${member(e.for_member)?.name}`}, payée par {member(e.paid_by)?.name ?? 'le compte commun'}</small></span>
                  <b className="num">{money(toCents(e.amount))}</b>
                </button>
                <button className="icon-btn" aria-label={`Répondre à ${label(e)}`} onClick={() => discuss(e)}><MessageSquare size={18} /></button>
              </div>}
              {m && <div className={'msg' + (mine ? ' mine' : '')}>
                <button className="bubble" onClick={() => setOpen(m)}>
                  {!mine && by && <span className="msg-by"><Dot m={by} />{by.name}</span>}
                  {m.expense_id && <span className="msg-about">{about ? label(about) : 'Dépense supprimée'}</span>}
                  <span className="msg-body">{m.body}</span><small>{hour(at)}</small>
                </button>
                {ASKS.test(m.body) && itemsOf(m).length > 0 && <button className="icon-btn" aria-label={`Ajouter aux courses : ${itemsOf(m).join(', ')}`} onClick={() => toShopping(itemsOf(m))}><ShoppingBasket size={18} /></button>}
              </div>}
            </li>
          );
        })}
      </ol>
      <form className="composer" onSubmit={send}>
        {replyTo && <p className="composer-note"><span>Réponse à <b>{label(replyTo)}</b></span><button type="button" className="icon-btn" aria-label="Annuler la réponse" onClick={() => discuss(null)}><X size={18} /></button></p>}
        {draft && <p className="composer-note" aria-live="polite"><span>Dépense {draft.kind === 'common' ? 'commune' : `pour ${member(draft.for_member)?.name}`} de <b>{money(toCents(draft.amount))}</b>, payée par {member(draft.paid_by)?.name ?? 'le compte commun'}</span><button type="button" className="link" onClick={() => { setAsMessage(true); field.current?.focus(); }}>Garder en message</button></p>}
        <div className="composer-row">
          <textarea ref={field} rows={1} aria-label="Message ou dépense" placeholder={replyTo ? 'Votre réponse' : 'Message, ou « Leclerc 42,50 »'} value={text} maxLength={1000} enterKeyHint="send"
            onChange={e => { setText(e.target.value); if (!e.target.value) setAsMessage(false); }}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
          <button className="btn primary icon" aria-label={draft ? 'Ajouter la dépense' : 'Envoyer'} disabled={!text.trim() || !me}><ArrowUp size={20} /></button>
        </div>
      </form>
      {open && <Sheet title="Message" onClose={() => setOpen(null)} footer={open.author === me?.id
        ? <DeleteButton label="Supprimer" onConfirm={() => { store.mutate({ table: 'messages', type: 'delete', match: { id: open.id } }); setOpen(null); }} /> : undefined}>
        <p className="msg-body">{open.body}</p>
        {itemsOf(open).length > 0 && <button className="btn" onClick={() => toShopping(itemsOf(open))}><ShoppingBasket size={16} />Ajouter aux courses : {itemsOf(open).join(', ')}</button>}
      </Sheet>}
      {edit && <ExpenseSheet expense={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
