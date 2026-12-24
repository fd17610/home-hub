import { useSyncExternalStore } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { emptyData, KEYS, TABLES, type Data, type Id, type TableName, type Tables } from './types';

export type Op = { [K in TableName]:
  | { table: K; type: 'upsert'; rows: Tables[K][] }
  | { table: K; type: 'delete'; match: Partial<Tables[K]> }
}[TableName];

type Row = Record<string, unknown>;

export function applyOp(d: Data, op: Op): Data {
  const rows = d[op.table] as unknown as Row[];
  if (op.type === 'delete') {
    const m = Object.entries(op.match);
    return { ...d, [op.table]: rows.filter(r => !m.every(([k, v]) => r[k] === v)) };
  }
  const keys = KEYS[op.table] as string[];
  const same = (a: Row, b: Row) => keys.every(k => a[k] === b[k]);
  let next = rows;
  for (const n of op.rows as unknown as Row[]) {
    const i = next.findIndex(r => same(r, n));
    next = i < 0 ? [...next, n] : next.map((r, j) => (j === i ? n : r));
  }
  return { ...d, [op.table]: next };
}

/** Où vivent les données : Supabase, ou la mémoire locale pour la démo. */
export interface Backend {
  load(household: Id): Promise<Data>;
  push(op: Op): Promise<void>;
  subscribe(household: Id, onChange: () => void): () => void;
}

/** Erreur définitive (refus de la base) : inutile de réessayer. */
export class RejectedError extends Error {}

/** Le fil ne garde sur le téléphone que les messages récents. */
const MAX_MESSAGES = 300;

export class SupabaseBackend implements Backend {
  constructor(private sb: SupabaseClient) {}

  async load(household: Id): Promise<Data> {
    const out = emptyData() as unknown as Record<TableName, Row[]>;
    await Promise.all(TABLES.map(async t => {
      if (t === 'messages') {
        const { data, error } = await this.sb.from(t).select('*').eq('household_id', household)
          .order('created_at', { ascending: false }).limit(MAX_MESSAGES);
        if (error) throw new Error(error.message);
        out[t] = data as Row[];
        return;
      }
      const size = 1000; // plafond de lignes par requête chez Supabase
      for (let from = 0; ; from += size) {
        let q = this.sb.from(t).select('*').eq(t === 'households' ? 'id' : 'household_id', household);
        for (const k of KEYS[t]) q = q.order(k);
        const { data, error } = await q.range(from, from + size - 1);
        if (error) throw new Error(error.message);
        out[t].push(...(data as Row[]));
        if (data.length < size) break;
      }
    }));
    return out as unknown as Data;
  }

  async push(op: Op) {
    let res;
    if (op.type === 'delete') {
      res = await this.sb.from(op.table).delete().match(op.match as Row);
    } else if (op.table === 'households') {
      const { id, name, categories, aisles, stores, joint_account, alert_hour, alert_days, time_zone } = op.rows[0];
      res = await this.sb.from('households').update({ name, categories, aisles, stores, joint_account, alert_hour, alert_days, time_zone }).eq('id', id);
    } else {
      res = await this.sb.from(op.table).upsert(op.rows as never, { onConflict: (KEYS[op.table] as string[]).join(',') });
    }
    if (!res.error) return;
    // Réseau coupé, session à rafraîchir ou serveur indisponible : on garde pour plus tard.
    const temporary = !res.status || res.status === 401 || res.status === 408 || res.status === 429 || res.status >= 500;
    throw temporary ? new Error(res.error.message) : new RejectedError(res.error.message);
  }

  subscribe(household: Id, onChange: () => void) {
    const ch = this.sb.channel('foyer-' + household);
    for (const t of TABLES) {
      ch.on('postgres_changes', {
        event: '*', schema: 'public', table: t,
        filter: `${t === 'households' ? 'id' : 'household_id'}=eq.${household}`,
      }, onChange);
    }
    ch.subscribe();
    return () => { void this.sb.removeChannel(ch); };
  }
}

export interface State {
  data: Data; household: Id; ready: boolean; pending: number; online: boolean; error: string | null;
}

const read = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage plein ou refusé */ } };

/**
 * Affiche tout de suite, enregistre ensuite. Les modifications faites sans réseau
 * attendent dans une file conservée sur le téléphone, puis partent dans l'ordre.
 */
export class Store {
  private state: State;
  private queue: Op[];
  private listeners = new Set<() => void>();
  private flushing = false;
  private stopped = false;
  private loading: Promise<void> | null = null;
  private again = false;
  private sent = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private cleanup: (() => void)[] = [];
  private kData: string;
  private kQueue: string;

  constructor(private backend: Backend, household: Id, scope: string, initial?: Data) {
    this.kData = `homehub:${scope}:${household}:data`;
    this.kQueue = `homehub:${scope}:${household}:queue`;
    const cached = initial ?? read<Data>(this.kData);
    this.queue = read<Op[]>(this.kQueue) ?? [];
    this.state = {
      data: cached ? { ...emptyData(), ...cached } : emptyData(), household, ready: !!cached,
      pending: this.queue.length, online: true, error: null,
    };
  }

  start() {
    this.stopped = false;
    const kick = () => { void this.flush().then(() => this.refresh()); };
    const visible = () => { if (document.visibilityState === 'visible') kick(); };
    window.addEventListener('online', kick);
    document.addEventListener('visibilitychange', visible);
    this.cleanup.push(
      () => window.removeEventListener('online', kick),
      () => document.removeEventListener('visibilitychange', visible),
      this.backend.subscribe(this.state.household, () => {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.refresh(), 250);
      }),
    );
    kick();
  }

  stop() { this.stopped = true; clearTimeout(this.timer); this.cleanup.forEach(f => f()); this.cleanup = []; }
  /** Efface les données gardées sur l'appareil (déconnexion). */
  forget() { this.stop(); try { localStorage.removeItem(this.kData); localStorage.removeItem(this.kQueue); } catch { /* rien à effacer */ } }

  get = () => this.state;
  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  clearError = () => this.set({ error: null });

  private set(p: Partial<State>) {
    if (this.stopped) return;
    this.state = { ...this.state, ...p };
    if (p.data) write(this.kData, p.data);
    this.listeners.forEach(f => f());
  }

  mutate(...ops: Op[]) {
    let data = this.state.data;
    for (const op of ops) data = applyOp(data, op);
    this.queue.push(...ops);
    write(this.kQueue, this.queue);
    this.set({ data, pending: this.queue.length });
    void this.flush();
  }

  async flush() {
    if (this.flushing || this.stopped) return;
    this.flushing = true;
    let rejected = false;
    try {
      while (this.queue.length && !this.stopped) {
        try {
          await this.backend.push(this.queue[0]);
        } catch (e) {
          if (!(e instanceof RejectedError)) { this.set({ online: false }); return; }
          rejected = true;
          this.set({ error: `Modification refusée : ${e.message}` });
        }
        this.queue.shift();
        this.sent++;
        write(this.kQueue, this.queue);
        this.set({ pending: this.queue.length, online: true });
      }
    } finally { this.flushing = false; }
    if (rejected) await this.refresh(); // revient à l'état réel de la base
  }

  refresh(): Promise<void> {
    if (this.loading) { this.again = true; return this.loading; }
    this.loading = (async () => {
      do {
        this.again = false;
        try {
          const before = this.sent;
          let data = await this.backend.load(this.state.household);
          // Une écriture partie pendant la lecture : la réponse est peut-être déjà périmée.
          if (this.sent !== before) { this.again = true; continue; }
          for (const op of this.queue) data = applyOp(data, op);
          this.set({ data, ready: true, online: true });
        } catch { this.set({ online: false }); }
      } while (this.again && !this.stopped);
    })().finally(() => { this.loading = null; });
    return this.loading;
  }
}

export const useStore = (s: Store) => useSyncExternalStore(s.subscribe, s.get);
