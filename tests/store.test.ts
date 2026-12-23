import { beforeEach, expect, it } from 'vitest';
import { RejectedError, Store, applyOp, type Backend, type Op } from '../src/lib/store';
import { emptyData, type Data, type ShoppingItem } from '../src/lib/types';

const mem = new Map<string, string>();
beforeEach(() => {
  mem.clear();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) } });
});
const item = (id: string): ShoppingItem => ({ id, household_id: 'h', name: id, aisle: '', store: '', checked: false, archived: false, created_at: '' });
const add = (id: string): Op => ({ table: 'shopping_items', type: 'upsert', rows: [item(id)] });
class Fake implements Backend {
  db: Data = emptyData(); mode: 'ok' | 'down' | 'reject' = 'ok'; onLoad?: () => Promise<void>;
  async load() { if (this.mode === 'down') throw new Error('réseau'); const snap = this.db; await this.onLoad?.(); return snap; }
  async push(op: Op) { if (this.mode === 'down') throw new Error('réseau'); if (this.mode === 'reject') throw new RejectedError('non'); this.db = applyOp(this.db, op); }
  subscribe() { return () => {}; }
}
const names = (s: Store) => s.get().data.shopping_items.map(i => i.id);
const tick = () => new Promise(r => setTimeout(r, 5));

it('garde les saisies hors ligne, même après fermeture, puis les envoie dans l’ordre', async () => {
  const b = new Fake(); b.mode = 'down';
  const s = new Store(b, 'h', 'u');
  s.mutate(add('x')); s.mutate(add('y')); await tick();
  expect(names(s)).toEqual(['x', 'y']); expect(s.get().online).toBe(false); expect(s.get().pending).toBe(2);
  b.mode = 'ok';
  const s2 = new Store(b, 'h', 'u');
  expect(names(s2)).toEqual(['x', 'y']);
  await s2.flush(); await s2.refresh();
  expect(b.db.shopping_items.map(i => i.id)).toEqual(['x', 'y']); expect(s2.get().pending).toBe(0);
});
it('revient à l’état de la base quand elle refuse, sans bloquer la file', async () => {
  const b = new Fake(); b.db = applyOp(b.db, add('ok')); b.mode = 'reject';
  const s = new Store(b, 'h', 'u'); await s.refresh();
  s.mutate(add('refus')); await tick();
  expect(names(s)).toEqual(['ok']); expect(s.get().error).toContain('refusée'); expect(s.get().pending).toBe(0);
});
it('une saisie pendant un rechargement ne disparaît pas', async () => {
  const b = new Fake(); const s = new Store(b, 'h', 'u');
  let once = true;
  b.onLoad = async () => { if (once) { once = false; s.mutate(add('z')); await tick(); } };
  await s.refresh();
  expect(names(s)).toEqual(['z']);
});
