import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { computeMonth, monthOf, today } from '../src/lib/calc';
import { emptyData, TABLES, type Data } from '../src/lib/types';

// Vraie base Postgres en mémoire, avec le minimum de ce que Supabase fournit.
const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b', X = '00000000-0000-4000-8000-0000000000ff';
const db = new PGlite();
const M = monthOf(today());
async function as<T = Record<string, unknown>>(uid: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async tx => {
    await tx.query(`select set_config('test.uid', $1, true)`, [uid ?? '']);
    await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`);
    return (await tx.query<T>(sql, params)).rows;
  }) as Promise<T[]>;
}
let hh = '', other = '', ma = '', mb = '';

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    create publication supabase_realtime;
    insert into auth.users values ('${A}'), ('${B}'), ('${X}');`);
  await db.exec(readFileSync('supabase/migrations/20261223000000_init.sql', 'utf8'));
  hh = (await as<{ id: string }>(A, `select public.create_household('Nous') id`))[0].id;
  other = (await as<{ id: string }>(X, `select public.create_household('Autres') id`))[0].id;
  ma = (await as<{ id: string }>(A, `insert into members (household_id, user_id, name) values ($1, $2, 'A') returning id`, [hh, A]))[0].id;
}, 60000);

describe('accès', () => {
  it('le code d’invitation donne accès au foyer, un code faux non', async () => {
    expect(await as(B, 'select * from households')).toHaveLength(0);
    await expect(as(B, `select join_household('FAUX')`)).rejects.toThrow(/inconnu/);
    const code = (await as<{ invite_code: string }>(A, 'select invite_code from households'))[0].invite_code;
    await as(B, 'select join_household($1)', [code.toLowerCase().replace(/(.{4})/g, '$1 ')]);
    mb = (await as<{ id: string }>(B, `insert into members (household_id, user_id, name) values ($1, $2, 'B') returning id`, [hh, B]))[0].id;
    expect(await as(B, 'select * from members')).toHaveLength(2);
  });
  it('un autre foyer ne voit et n’écrit rien', async () => {
    await as(A, `insert into loyalty_cards (household_id, store, number, format) values ($1, 'Carrefour', '123', 'CODE128')`, [hh]);
    for (const t of TABLES) expect((await as<{ n: number }>(X, `select count(*)::int n from ${t} where ${t === 'households' ? 'id' : 'household_id'} = '${hh}'`))[0].n, t).toBe(0);
    await expect(as(X, `insert into shopping_items (household_id, name) values ($1, 'intrus')`, [hh])).rejects.toThrow(/row-level security/);
    await expect(as(X, `insert into household_users values ($1, $2)`, [hh, X])).rejects.toThrow(/permission denied/);
    expect(await as(X, `delete from members where household_id = $1 returning id`, [hh])).toHaveLength(0);
    await expect(as(X, 'select create_widget_token($1)', [hh])).rejects.toThrow(/refusé/);
    await expect(as(X, 'select renew_invite_code($1)', [hh])).rejects.toThrow(/refusé/);
  });
  it('impossible de mêler les membres de deux foyers', async () => {
    await expect(as(X, `insert into expenses (household_id, date, amount, kind, paid_by) values ($1, now(), 5, 'common', $2)`, [other, ma])).rejects.toThrow(/foreign key/);
  });
  it('sans connexion, tout est fermé', async () => {
    for (const t of [...TABLES, 'household_users', 'widget_tokens']) await expect(as(null, `select * from ${t}`), t).rejects.toThrow(/permission denied/);
    await expect(as(null, `select create_household('x')`)).rejects.toThrow(/permission denied/);
    await expect(as(null, `select split_by_income('${hh}', '${M}', 100)`)).rejects.toThrow(/permission denied/);
  });
  it('on ne peut pas prendre le profil de quelqu’un', async () => {
    await expect(as(B, `update members set user_id = $1 where id = $2`, [B, ma])).rejects.toThrow(/autre compte/);
    await expect(as(B, `insert into members (household_id, user_id, name) values ($1, $2, 'C')`, [hh, X])).rejects.toThrow(/autre compte/);
    await as(B, `update members set name = 'A' where id = $1`, [ma]);
  });
});

describe('widget', () => {
  it('donne les mêmes chiffres que l’application, sur 25 jeux aléatoires', async () => {
    const tok = (await as<{ t: string }>(A, 'select create_widget_token($1) t', [hh]))[0].t;
    const rnd = (n: number) => Math.floor(Math.random() * n);
    const pick = <T,>(a: T[]) => a[rnd(a.length)];
    const cents = (n: number) => (1 + rnd(n)) / 100;
    const start = `${M.slice(0, 8)}`;
    for (let k = 0; k < 25; k++) {
      await db.exec('delete from expenses; delete from settlements; delete from deposits; delete from incomes; delete from budgets;');
      for (const id of [ma, mb]) if (k % 5) await as(A, 'insert into incomes values ($1,$2,$3,$4)', [hh, id, pick([M, '2025-01-01', '2030-01-01']), cents(500000)]);
      if (k % 4) await as(A, 'insert into budgets values ($1,$2,$3)', [hh, pick([M, '2025-01-01']), cents(300000)]);
      for (let i = 0; i < 12; i++) {
        const kind = pick(['common', 'personal']);
        await as(A, 'insert into expenses (household_id,date,amount,kind,paid_by,for_member) values ($1,$2,$3,$4,$5,$6)',
          [hh, pick([start + '01', start + '28', '2025-03-03']), cents(20000), kind, pick([ma, mb, null]), kind === 'personal' ? pick([ma, mb]) : null]);
      }
      await as(A, 'insert into settlements (household_id,from_member,to_member,month,date,amount) values ($1,$2,$3,$4,$4,$5)', [hh, ...(k % 2 ? [ma, mb] : [mb, ma]), M, cents(5000)]);
      await as(A, 'insert into deposits (household_id,member_id,month,date,amount) values ($1,$2,$3,$3,$4)', [hh, ma, M, cents(50000)]);
      const d = emptyData() as unknown as Record<string, unknown[]>;
      for (const t of TABLES) d[t] = (await as<{ j: unknown }>(A, `select to_jsonb(${t}) j from ${t}`)).map(r => r.j);
      const r = computeMonth(d as unknown as Data, M);
      const l = r.lines.find(x => x.member.id === ma)!;
      const w = (await as<{ w: { balance: number; due: number; common: number } }>(null, 'select widget_summary($1) w', [tok]))[0].w;
      expect([w.balance, w.due, w.common].map(x => Math.round(x * 100))).toEqual([l.balance, l.toDeposit, r.common]);
    }
  });
  it('un jeton faux ou remplacé ne donne rien', async () => {
    await expect(as(null, `select widget_summary('faux')`)).rejects.toThrow(/invalide/);
    const t1 = (await as<{ t: string }>(A, 'select create_widget_token($1) t', [hh]))[0].t;
    await as(A, 'select create_widget_token($1)', [hh]);
    await expect(as(A, 'select create_widget_token($1, $2)', [hh, 'Mars/Base'])).rejects.toThrow(/time zone/);
    await as(A, 'select create_widget_token($1, $2)', [hh, 'America/New_York']);
    await expect(as(null, 'select widget_summary($1)', [t1])).rejects.toThrow(/invalide/);
  });
});

describe('clôture', () => {
  it('fige les dépenses et revenus, laisse passer les remboursements', async () => {
    await as(A, `insert into expenses (household_id,date,amount,kind) values ($1,'2025-03-03',10,'common')`, [hh]);
    await as(A, `insert into closings (household_id, month) values ($1, '2025-03-01')`, [hh]);
    const no = /clôturé/;
    await expect(as(A, `insert into expenses (household_id,date,amount,kind) values ($1,'2025-03-31',5,'common')`, [hh])).rejects.toThrow(no);
    await expect(as(A, `update expenses set date = '2025-04-01' where date = '2025-03-03'`)).rejects.toThrow(no);
    await expect(as(A, `delete from expenses where date = '2025-03-03'`)).rejects.toThrow(no);
    await expect(as(A, `insert into incomes values ($1,$2,'2025-03-01',1)`, [hh, ma])).rejects.toThrow(no);
    await as(A, `insert into settlements (household_id,from_member,to_member,month,date,amount) values ($1,$2,$3,'2025-03-01','2025-04-02',5)`, [hh, ma, mb]);
    await as(A, `delete from closings where month = '2025-03-01'`);
    await as(A, `delete from expenses where date = '2025-03-03'`);
  });
});
