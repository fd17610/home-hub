import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Camera, ImageUp, Plus } from 'lucide-react';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { cardError, cleanNumber, guessFormat, scanCamera, scanFile, storeColor, STORES } from '../lib/cards';
import type { CardFormat, LoyaltyCard } from '../lib/types';
import { useApp } from '../ui/app';
import { DeleteButton, Empty, Field, Sheet } from '../ui/kit';

export function Code({ number, format }: { number: string; format: CardFormat }) {
  const svg = useRef<SVGSVGElement>(null);
  const [qr, setQr] = useState('');
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setBad(false);
    if (format === 'QR') { QRCode.toDataURL(number, { margin: 2, width: 480 }).then(setQr, () => setBad(true)); return; }
    try { JsBarcode(svg.current!, number, { format, width: 3, height: 130, margin: 0, displayValue: false, background: '#ffffff', lineColor: '#000000' }); }
    catch { setBad(true); }
  }, [number, format]);
  if (bad) return <p className="field-error">Ce numéro ne correspond pas au format choisi.</p>;
  return format === 'QR' ? <img className="qr" src={qr || undefined} alt="QR code de la carte" /> : <svg ref={svg} className="barcode" role="img" aria-label="Code-barres de la carte" />;
}

function CardView({ card, onEdit, onClose }: { card: LoyaltyCard; onEdit: () => void; onClose: () => void }) {
  const { state } = useApp();
  const holder = state.data.members.find(m => m.id === card.holder);
  useEffect(() => {
    // L'écran reste allumé pendant le passage en caisse.
    let lock: WakeLockSentinel | undefined, gone = false;
    navigator.wakeLock?.request('screen').then(l => { if (gone) void l.release(); else lock = l; }).catch(() => {});
    return () => { gone = true; void lock?.release(); };
  }, []);
  return (
    <Sheet title={card.store} onClose={onClose} footer={<button className="btn grow" onClick={onEdit}>Modifier la carte</button>}>
      <div className="card-code"><Code number={card.number} format={card.format} /><p className="card-number">{card.number}</p></div>
      <p className="field-hint center">{holder ? `Carte au nom de ${holder.name}. ` : ''}Montez la luminosité si la caisse ne lit pas le code.</p>
    </Sheet>
  );
}

function CardForm({ card, onClose }: { card?: LoyaltyCard; onClose: () => void }) {
  const { state, store, household, toast, me, demo } = useApp();
  const [shop, setShop] = useState(card?.store ?? '');
  const [number, setNumber] = useState(card?.number ?? '');
  const [format, setFormat] = useState<CardFormat>(card?.format ?? 'CODE128');
  const [auto, setAuto] = useState(!card);
  const [holder, setHolder] = useState(card ? card.holder ?? '' : me?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const n = cleanNumber(number);
  const fmt = auto ? guessFormat(n) : format;
  const got = (s: { number: string; format: CardFormat }) => { setNumber(s.number); setFormat(s.format); setAuto(false); setScanning(false); setError(null); setMsg('Code lu. Vérifiez qu’il correspond à la carte.'); };

  useEffect(() => {
    if (!scanning) return;
    let stop: (() => void) | undefined, gone = false;
    scanCamera(video.current!, got).then(s => { if (gone) s(); else stop = s; })
      .catch(() => { if (!gone) { setScanning(false); setMsg('Caméra indisponible. Choisissez une photo de la carte ou saisissez le numéro.'); } });
    return () => { gone = true; stop?.(); };
  }, [scanning]);

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!shop.trim()) { setError('Indiquez l’enseigne.'); return; }
    const err = cardError(n, fmt);
    if (err) { setError(err); return; }
    store.mutate({ table: 'loyalty_cards', type: 'upsert', rows: [{ id: card?.id ?? crypto.randomUUID(), household_id: household.id, store: shop.trim(), number: n, format: fmt, color: storeColor(shop), holder: holder || null, created_at: card?.created_at ?? new Date().toISOString() }] });
    toast('Carte enregistrée'); onClose();
  };
  return (
    <Sheet title={card ? 'Modifier la carte' : 'Nouvelle carte'} onClose={onClose} footer={<>
      {card && <DeleteButton label="Supprimer" onConfirm={() => { store.mutate({ table: 'loyalty_cards', type: 'delete', match: { id: card.id } }); toast('Carte supprimée'); onClose(); }} />}
      <button form="f-card" className="btn primary grow">Enregistrer la carte</button></>}>
      <form id="f-card" className="form" onSubmit={save}>
        {scanning ? <div className="scan"><video ref={video} muted playsInline /><button type="button" className="btn" onClick={() => setScanning(false)}>Arrêter</button></div> : (
          <div className="two">
            {!demo && <button type="button" className="btn" onClick={() => { setMsg(null); setScanning(true); }}><Camera size={18} />Scanner</button>}
            <label className="btn"><ImageUp size={18} />Depuis une photo<input className="sr" type="file" accept="image/*" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setMsg('Lecture de la photo…'); scanFile(f).then(got, () => setMsg('Aucun code lisible sur cette photo. Cadrez le code-barres de près, ou saisissez le numéro.')); } }} /></label>
          </div>)}
        {msg && <p className="note" role="status">{msg}</p>}
        <Field label="Enseigne"><input value={shop} list="shops" maxLength={60} placeholder="Carrefour" onChange={e => setShop(e.target.value)} /><datalist id="shops">{STORES.map(s => <option key={s.name} value={s.name} />)}</datalist></Field>
        <Field label="Numéro sous le code-barres"><input value={number} maxLength={200} autoComplete="off" inputMode={fmt === 'QR' ? 'text' : 'numeric'} onChange={e => { setNumber(e.target.value); setError(null); }} /></Field>
        <div className="two">
          <Field label="Format"><select value={auto ? 'auto' : format} onChange={e => { if (e.target.value === 'auto') setAuto(true); else { setAuto(false); setFormat(e.target.value as CardFormat); } }}>
            <option value="auto">Automatique</option><option value="EAN13">EAN-13</option><option value="EAN8">EAN-8</option><option value="CODE128">Code 128</option><option value="QR">QR code</option></select></Field>
          <Field label="Titulaire"><select value={holder} onChange={e => setHolder(e.target.value)}><option value="">Tout le foyer</option>{state.data.members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
        </div>
        {n && !cardError(n, fmt) && <div className="card-code small"><Code number={n} format={fmt} /></div>}
        {error && <p className="field-error" role="alert">{error}</p>}
      </form>
    </Sheet>
  );
}

export function Cards() {
  const { state } = useApp();
  const [open, setOpen] = useState<LoyaltyCard | null>(null);
  const [form, setForm] = useState<LoyaltyCard | 'new' | null>(null);
  const cards = [...state.data.loyalty_cards].sort((a, b) => a.store.localeCompare(b.store, 'fr'));
  return (
    <div className="page">
      <header className="page-head"><h1>Cartes de fidélité</h1><button className="btn primary" onClick={() => setForm('new')}><Plus size={18} />Ajouter</button></header>
      {!cards.length && <Empty title="Aucune carte enregistrée"><p className="muted">Scannez vos cartes Carrefour, Leclerc et autres une fois : elles s’affichent ensuite en caisse, même sans réseau.</p></Empty>}
      <ul className="cards">{cards.map(c => (
        <li key={c.id}><button style={{ background: c.color }} onClick={() => setOpen(c)}><b>{c.store}</b><span>{state.data.members.find(m => m.id === c.holder)?.name ?? 'Tout le foyer'}</span><small>{c.number.length > 16 ? c.number.slice(0, 16) + '…' : c.number}</small></button></li>))}</ul>
      {open && <CardView card={open} onEdit={() => { setForm(open); setOpen(null); }} onClose={() => setOpen(null)} />}
      {form && <CardForm card={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </div>
  );
}
