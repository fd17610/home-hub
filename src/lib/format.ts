import type { Month } from './types';
const eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const eur0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
export const money = (cents: number) => eur.format(cents / 100);
export const moneyShort = (cents: number) => (cents % 100 ? eur : eur0).format(cents / 100);
export const percent = (r: number) => (r * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' %';

const local = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const monthLabel = (m: Month) => {
  const s = local(m).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  return s[0].toUpperCase() + s.slice(1);
};
export const monthShort = (m: Month) => local(m).toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '');
export const dayLabel = (d: string) => local(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

/** Accepte « 12,50 », « 12.50 », « 1 200 € ». Renvoie null si ce n'est pas un montant. */
export function parseAmount(s: string): number | null {
  const t = s.replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n < 1e9 ? n : null;
}
export const amountInput = (n: number) => n.toFixed(2).replace(/\.00$/, '').replace('.', ',');
/** « de Marie », « d'Alice » */
export const de = (name: string) => (/^[aeiouyhâàéèêëîïôœæ]/i.test(name) ? "d'" : 'de ') + name;
