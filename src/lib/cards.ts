import type { CardFormat } from './types';

const checksum = (digits: string) => {
  // Poids 3 et 1 en alternance, en partant de la droite (hors clé).
  const sum = [...digits].reverse().reduce((s, c, i) => s + Number(c) * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10;
};
export const validEan = (n: string) =>
  /^(\d{8}|\d{13})$/.test(n) && checksum(n.slice(0, -1)) === Number(n.at(-1));

export const cleanNumber = (s: string) => (/^[\d\s.-]+$/.test(s) ? s.replace(/[\s.-]/g, '') : s.trim());

/** Format le plus probable d'après le numéro ; modifiable à la main. */
export const guessFormat = (n: string): CardFormat =>
  validEan(n) ? (n.length === 13 ? 'EAN13' : 'EAN8') : 'CODE128';

export function cardError(number: string, format: CardFormat): string | null {
  if (!number) return 'Saisissez le numéro de la carte.';
  if (format === 'EAN13' && !(number.length === 13 && validEan(number))) return 'Ce numéro n’est pas un EAN-13 valide. Vérifiez les chiffres ou choisissez Code 128.';
  if (format === 'EAN8' && !(number.length === 8 && validEan(number))) return 'Ce numéro n’est pas un EAN-8 valide. Vérifiez les chiffres ou choisissez Code 128.';
  if (format === 'CODE128' && !/^[\x20-\x7e]{1,48}$/.test(number)) return 'Le Code 128 accepte 48 caractères au plus, sans accents.';
  return null;
}

export const STORES: { name: string; color: string }[] = [
  { name: 'Carrefour', color: '#1e5aa8' }, { name: 'E.Leclerc', color: '#0b6cb0' },
  { name: 'Intermarché', color: '#c4161c' }, { name: 'Auchan', color: '#b3121d' },
  { name: 'Lidl', color: '#0050aa' }, { name: 'Coopérative U', color: '#00707a' },
  { name: 'Monoprix', color: '#a01a2b' }, { name: 'Casino', color: '#00693c' },
  { name: 'Picard', color: '#1f3f77' }, { name: 'Decathlon', color: '#3643ba' },
  { name: 'Fnac', color: '#8a5a00' }, { name: 'Ikea', color: '#0058a3' },
  { name: 'Leroy Merlin', color: '#3f7d20' }, { name: 'Sephora', color: '#222222' },
];
export const storeColor = (name: string) => {
  const n = name.trim().toLowerCase();
  return STORES.find(s => s.name.toLowerCase() === n || s.name.toLowerCase().replace('e.', '') === n)?.color ?? '#3d4a5c';
};

export type Scanned = { number: string; format: CardFormat };
const toFormat = (zxing: string, text: string): CardFormat =>
  zxing === 'EAN_13' ? 'EAN13' : zxing === 'EAN_8' ? 'EAN8' : zxing === 'QR_CODE' ? 'QR' : guessFormat(text) === 'EAN13' && zxing !== 'CODE_128' ? 'EAN13' : 'CODE128';

async function reader() {
  // Chargé seulement au moment de scanner : le reste de l'application reste léger.
  const [{ BrowserMultiFormatReader }, { BarcodeFormat }] = await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
  return { r: new BrowserMultiFormatReader(), name: (f: number) => BarcodeFormat[f] };
}
export async function scanFile(file: File): Promise<Scanned> {
  const { r, name } = await reader();
  const url = URL.createObjectURL(file);
  try {
    const res = await r.decodeFromImageUrl(url);
    return { number: res.getText(), format: toFormat(name(res.getBarcodeFormat()), res.getText()) };
  } finally { URL.revokeObjectURL(url); }
}
export async function scanCamera(video: HTMLVideoElement, onResult: (s: Scanned) => void): Promise<() => void> {
  const { r, name } = await reader();
  let done = false;
  const controls = await r.decodeFromConstraints({ video: { facingMode: 'environment' } }, video, (res, _e, c) => {
    if (!res || done) return;
    done = true; c.stop();
    onResult({ number: res.getText(), format: toFormat(name(res.getBarcodeFormat()), res.getText()) });
  });
  return () => { done = true; controls.stop(); };
}
