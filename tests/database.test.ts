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
    alter default privileges in schema public grant all on tables to service_role;
    create publication supabase_realtime;
    create schema net; create schema cron; create table net.sent (url text, body jsonb, headers jsonb);
    create function net.http_post(url text, body jsonb, headers jsonb) returns bigint language sql as $$ insert into net.sent values ($1, $2, $3); select 1::bigint $$;
    create function cron.schedule(text, text, text) returns bigint language sql as $$ select 1::bigint $$;
    create function cron.unschedule(text) returns boolean language sql as $$ select true $$;
    insert into auth.users values ('${A}'), ('${B}'), ('${X}');`);
  await db.exec(readFileSync('supabase/migrations/20261223000000_init.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20261223170000_fil.sql', 'utf8').replace(/^create extension.*$/gm, ''));
  await db.exec(readFileSync('supabase/migrations/20261223190000_widget_ajout.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20261223200000_widget_fil.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20261223210000_widget_direct.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20261223230000_cuisine.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20261224040000_alerte_frigo.sql', 'utf8'));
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
    for (const t of [...TABLES, 'household_users', 'widget_tokens', 'push_subscriptions', 'push_config', 'widget_push']) await expect(as(null, `select * from ${t}`), t).rejects.toThrow(/permission denied/);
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

describe('fil', () => {
  it('chacun écrit en son nom, le foyer lit, les autres non', async () => {
    const add = (uid: string, author: string, h = hh) => as<{ id: string }>(uid, `insert into messages (household_id, author, body) values ($1,$2,'Coucou') returning id`, [h, author]);
    const [m] = await add(A, ma);
    await expect(add(A, mb)).rejects.toThrow(/row-level security/);
    await expect(add(X, ma)).rejects.toThrow(/row-level security/);
    expect(await as(B, 'select * from messages')).toHaveLength(1);
    expect(await as(X, 'select * from messages')).toHaveLength(0);
    expect(await as(B, 'delete from messages where id = $1 returning id', [m.id])).toHaveLength(0);
    expect(await as(B, `update messages set body = 'x' where id = $1 returning id`, [m.id])).toHaveLength(0);
    expect(await as(A, 'delete from messages where id = $1 returning id', [m.id])).toHaveLength(1);
  });
  it('supprimer une dépense garde les réponses', async () => {
    const [e] = await as<{ id: string }>(A, `insert into expenses (household_id,date,amount,kind) values ($1,$2,9,'common') returning id`, [hh, M]);
    await as(A, `insert into messages (household_id, author, body, expense_id) values ($1,$2,'?',$3)`, [hh, ma, e.id]);
    await as(A, 'delete from expenses where id = $1', [e.id]);
    expect(await as(A, 'select expense_id, household_id from messages')).toEqual([{ expense_id: null, household_id: hh }]);
  });
});

describe('dépenses récurrentes', () => {
  it('rattrape les mois passés une seule fois, sans toucher aux mois clôturés', async () => {
    await db.exec('delete from expenses');
    await as(A, `insert into closings (household_id, month) values ($1, '2025-03-01')`, [hh]);
    await as(A, `insert into recurring (household_id,description,amount,kind,paid_by,day,next_month) values ($1,'Loyer',1000,'common',$2,31,'2025-01-01')`, [hh, ma]);
    const run = async (d: string) => (await db.query<{ n: number }>('select run_recurring($1::date) n', [d])).rows[0].n;
    const dates = async () => (await as<{ d: string }>(A, 'select date::text d from expenses order by 1')).map(r => r.d);
    expect(await run('2025-01-30')).toBe(0);
    expect(await run('2025-02-28')).toBe(2);
    expect(await run('2025-02-28')).toBe(0);
    expect(await run('2025-04-30')).toBe(1);
    expect(await dates()).toEqual(['2025-01-31', '2025-02-28', '2025-04-30']);
    expect(await as(X, 'select * from recurring')).toHaveLength(0);
    await expect(as(A, 'select run_recurring()')).rejects.toThrow(/permission denied/);
    await as(A, `delete from closings where month = '2025-03-01'`);
  });
});

describe('notifications', () => {
  const key = 'B'.repeat(87), auth = 'a'.repeat(22), url = 'https://fcm.googleapis.com/fcm/send/1';
  const sent = async () => { const r = (await db.query<{ body: Record<string, string> }>('select body from net.sent')).rows; await db.exec('delete from net.sent'); return r.map(x => x.body); };
  const sub = (uid: string, h: string, u = url) => as(uid, 'select subscribe_push($1,$2,$3,$4)', [h, u, key, auth]);
  it('rien ne part tant que les clés ne sont pas créées', async () => {
    expect(await sent()).toEqual([]);
    await db.exec(`update push_config set public_key = 'pub'`);
  });
  it('prévient l’autre personne d’un message ou d’une dépense, pas d’un import ni d’une récurrence', async () => {
    await as(A, `insert into messages (household_id, author, body) values ($1,$2,'Du pain ?')`, [hh, ma]);
    await as(B, `insert into expenses (household_id,date,amount,kind,description) values ($1,$2,42.5,'common','Leclerc')`, [hh, M]);
    const [m, e, ...rest] = await sent();
    expect(rest).toEqual([]);
    expect(m).toMatchObject({ household: hh, except: A, body: 'Du pain ?' });
    expect(e).toMatchObject({ household: hh, except: B, title: 'B a ajouté Leclerc', body: '42,50 €, dépense commune' });
    await as(A, `insert into expenses (household_id,date,amount,kind) values ($1,$2,1,'common'),($1,$2,2,'common')`, [hh, M]);
    await as(A, `update expenses set amount = 3 where amount = 2`);
    await db.query(`insert into expenses (household_id,date,amount,kind) values ($1,$2,1,'common')`, [hh, M]);
    expect(await sent()).toEqual([]);
  });
  it('abonnement réservé au foyer, réglages secrets', async () => {
    await expect(sub(X, hh)).rejects.toThrow(/refusé/);
    await expect(as(X, 'select test_push($1)', [hh])).rejects.toThrow(/refusé/);
    await expect(sub(A, hh, 'https://exemple.fr/x')).rejects.toThrow(/check constraint/);
    await sub(A, hh); await sub(B, hh);
    expect(await as(A, 'select * from push_subscriptions')).toHaveLength(0);
    expect(await as(B, 'select * from push_subscriptions')).toHaveLength(1);
    await expect(as(A, 'select * from push_config')).rejects.toThrow(/permission denied/);
    await expect(as(A, `select send_push('{}')`)).rejects.toThrow(/permission denied/);
    expect(await as(A, 'select push_public_key() k')).toEqual([{ k: 'pub' }]);
    await expect(as(null, 'select push_public_key()')).rejects.toThrow(/permission denied/);
    await as(A, 'select test_push($1)', [hh]);
    expect(await sent()).toMatchObject([{ only: A }]);
  });
});

describe('ajout depuis le widget', () => {
  const add = (t: string, id: string, amount: number, label: string, who: string | null = null) =>
    as(null, 'select widget_add_expense($1,$2,$3,$4,$5)', [t, id, amount, label, who]);
  const id = (n: number) => `00000000-0000-4000-9000-00000000000${n}`;
  it('ajoute au nom du propriétaire du jeton, une seule fois, avec la catégorie habituelle', async () => {
    await db.exec('delete from expenses; delete from net.sent');
    await db.query(`insert into expenses (household_id,date,amount,kind,description,category) values ($1,current_date,1,'common','Leclerc','Alimentation')`, [hh]);
    const t = (await as<{ t: string }>(A, 'select create_widget_token($1) t', [hh]))[0].t;
    const f = (await as<{ f: { me: string; people: { id: string }[]; labels: string[] } }>(null, 'select widget_form($1) f', [t]))[0].f;
    expect(f).toMatchObject({ me: ma, labels: ['Leclerc'] });
    expect(f.people.map(p => p.id)).toEqual([ma, mb]);
    await add(t, id(1), 42.5, ' leclerc '); await add(t, id(1), 42.5, 'leclerc');
    await add(t, id(2), 30, 'leclerc drive', mb);
    await add(t, id(3), 5, '');
    const rows = await as(A, `select description, category, amount::float a, kind, paid_by, for_member from expenses where id::text like '%-9000-%' order by id`);
    expect(rows).toEqual([
      { description: 'Leclerc', category: 'Alimentation', a: 42.5, kind: 'common', paid_by: ma, for_member: null },
      { description: 'Leclerc drive', category: 'Alimentation', a: 30, kind: 'personal', paid_by: ma, for_member: mb },
      { description: '', category: 'Autres', a: 5, kind: 'common', paid_by: ma, for_member: null },
    ]);
    const sent = (await db.query<{ body: Record<string, string> }>('select body from net.sent')).rows;
    expect(sent).toHaveLength(3);
    expect(sent[0].body).toMatchObject({ except: A, title: 'A a ajouté Leclerc' });
    await expect(add(t, id(4), 0, 'x')).rejects.toThrow(/Montant/);
    const stranger = (await as<{ id: string }>(X, `insert into members (household_id, user_id, name) values ($1,$2,'X') returning id`, [other, X]))[0].id;
    await expect(add(t, id(4), 1, 'x', stranger)).rejects.toThrow(/foreign key/);
    await db.query(`insert into closings (household_id, month) values ($1, date_trunc('month', current_date))`, [hh]);
    await expect(add(t, id(5), 1, 'x')).rejects.toThrow(/clôturé/);
    await db.exec('delete from closings');
  });
  it('envoie un message au nom du propriétaire et montre le fil du foyer', async () => {
    await db.exec('delete from messages; delete from net.sent');
    const t = (await as<{ t: string }>(A, 'select create_widget_token($1) t', [hh]))[0].t;
    const send = (tok: string, body: string) => as(null, 'select widget_send_message($1,$2,$3)', [tok, id(7), body]);
    await send(t, ' Du pain ? '); await send(t, 'Du pain ?');
    expect(await as(B, 'select author, body from messages')).toEqual([{ author: ma, body: 'Du pain ?' }]);
    const sent = (await db.query<{ body: Record<string, string> }>('select body from net.sent')).rows;
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatchObject({ except: A, title: 'A', body: 'Du pain ?' });
    await as(X, `insert into messages (household_id, author, body) select household_id, id, 'secret' from members where user_id = $1`, [X]);
    const feed = (await as<{ f: { feed: { text: string; amount: number | null; by: string; at: number }[] } }>(null, 'select widget_form($1) f', [t]))[0].f.feed;
    expect(feed.at(-1)).toMatchObject({ text: 'Du pain ?', amount: null, by: ma });
    expect(feed.filter(e => e.amount).length).toBe(4);
    expect(feed.map(e => e.text)).not.toContain('secret');
    expect(feed.map(e => e.at)).toEqual(feed.map(e => e.at).toSorted((a, b) => a - b));
    await expect(send(t, '  ')).rejects.toThrow(/vide/);
    await expect(send('faux', 'x')).rejects.toThrow(/invalide/);
  });
  it('réveille les widgets du foyer quand le fil change', async () => {
    const url = (n: number) => `https://fcm.googleapis.com/fcm/send/abc:APA91_${n}`;
    const t = (await as<{ t: string }>(A, 'select create_widget_token($1) t', [hh]))[0].t;
    const silent = async () => { const r = (await db.query<{ body: Record<string, unknown> }>('select body from net.sent')).rows; await db.exec('delete from net.sent'); return r.filter(x => x.body.silent).map(x => x.body.household); };
    await silent();
    await as(A, `update expenses set amount = 6 where id = $1`, [id(3)]);
    expect(await silent()).toEqual([]);
    for (let n = 1; n <= 7; n++) await as(null, 'select widget_subscribe($1,$2)', [t, url(n)]);
    expect((await db.query('select 1 from widget_push')).rows).toHaveLength(5);
    expect((await db.query('select 1 from widget_push where endpoint = $1', [url(7)])).rows).toHaveLength(1);
    await as(A, `update expenses set amount = 7 where id = $1`, [id(3)]);
    await as(A, `delete from expenses where id = $1`, [id(3)]);
    await as(A, `delete from messages where id = $1`, [id(7)]);
    await db.query(`insert into expenses (household_id,date,amount,kind) values ($1,current_date,1,'common')`, [hh]);
    expect(await silent()).toEqual([hh, hh, hh, hh]);
    await expect(as(null, 'select widget_subscribe($1,$2)', [t, 'https://exemple.fr/x'])).rejects.toThrow(/check constraint/);
    await expect(as(null, 'select widget_subscribe($1,$2)', ['faux', url(1)])).rejects.toThrow(/invalide/);
    await expect(as(A, 'select * from widget_push')).rejects.toThrow(/permission denied/);
  });
  it('refuse un jeton faux et l’accès aux fonctions internes', async () => {
    await expect(as(null, `select widget_form('faux')`)).rejects.toThrow(/invalide/);
    await expect(add('faux', id(6), 1, 'x')).rejects.toThrow(/invalide/);
    await expect(as(null, `select widget_owner('faux')`)).rejects.toThrow(/permission denied/);
  });
  it('le foyer active ou désactive le compte commun', async () => {
    expect(await as(A, 'select joint_account j from households')).toEqual([{ j: false }]);
    await as(B, 'update households set joint_account = true');
    expect(await as(A, 'select joint_account j from households')).toEqual([{ j: true }]);
  });
});

describe('cuisine', () => {
  it('le foyer partage recettes, repas et frigo, les autres non', async () => {
    const [r] = await as<{ id: string }>(A, `insert into recipes (household_id, name, ingredients) values ($1, 'Quiche', '[{"name":"Œufs","qty":3,"unit":""},{"name":"Sel","qty":null,"unit":""}]') returning id`, [hh]);
    await as(B, `insert into meals (household_id, date, slot, recipe_id, title) values ($1, $2, 'soir', $3, 'Quiche')`, [hh, today(), r.id]);
    await as(B, `insert into stock_items (household_id, name, qty) values ($1, 'Œufs', 6)`, [hh]);
    await as(A, `insert into shopping_items (household_id, name, qty, unit) values ($1, 'Farine', 0.5, 'kg')`, [hh]);
    for (const t of ['recipes', 'meals', 'stock_items']) { expect(await as(A, `select * from ${t}`), t).toHaveLength(1); expect(await as(X, `select * from ${t}`), t).toHaveLength(0); }
    await expect(as(X, `insert into meals (household_id, date, slot, recipe_id, title) values ($1, now(), 'midi', $2, 'x')`, [other, r.id])).rejects.toThrow(/foreign key/);
    await expect(as(X, `insert into stock_items (household_id, name) values ($1, 'x')`, [hh])).rejects.toThrow(/row-level security/);
    await as(A, 'delete from recipes');
    expect(await as(A, 'select recipe_id, title from meals')).toEqual([{ recipe_id: null, title: 'Quiche' }]);
  });
  it('refuse des ingrédients mal formés', async () => {
    for (const bad of ['{}', '[1]', '[{"name":"","qty":1,"unit":""}]', '[{"name":"a","qty":"1","unit":""}]', '[{"name":"a","qty":1}]', '[{"name":"a","unit":""}]'])
      await expect(as(A, `insert into recipes (household_id, name, ingredients) values ($1, 'x', $2::jsonb)`, [hh, bad]), bad).rejects.toThrow(/check constraint/);
  });
  it('prévient à l’heure et avec l’avance choisies par le foyer', async () => {
    await db.exec(`delete from stock_items; delete from net.sent;`);
    for (const [n, d, p] of [['Crème', '2026-05-10', 'frigo'], ['Lait', '2026-05-11', 'frigo'], ['Beurre', '2026-05-11', 'frigo'], ['Riz', '2026-05-13', 'placard'], ['Glace', '2026-05-11', 'congelateur']])
      await as(A, 'insert into stock_items (household_id, name, expires, place) values ($1,$2,$3,$4)', [hh, n, d, p]);
    const run = async (at: string) => { await db.query('select notify_expiring($1)', [at]); const r = (await db.query<{ body: Record<string, string> }>('select body from net.sent')).rows.map(x => [x.body.title, x.body.body, x.body.tag]); await db.exec('delete from net.sent'); return r; };
    const set = (v: string) => as(B, `update households set ${v}`);
    await set(`time_zone = 'America/Martinique'`);
    // 22 h UTC = 18 h en Martinique, le 10 mai : par défaut, la veille.
    expect(await run('2026-05-10T22:00:05Z')).toEqual([['2 produits à finir demain', 'Beurre, Lait', 'frigo']]);
    for (const at of ['2026-05-10T21:00:00Z', '2026-05-10T23:00:00Z', '2026-05-10T16:00:00Z', '2026-05-09T04:00:00Z']) expect(await run(at), at).toEqual([]);
    await set('alert_hour = 21, alert_days = 0');
    // 1 h UTC le 11 est encore le 10 au soir en Martinique.
    expect(await run('2026-05-11T01:00:00Z')).toEqual([['Un produit à finir aujourd\'hui', 'Crème', 'frigo']]);
    await set('alert_days = 3'); expect(await run('2026-05-11T01:00:00Z')).toEqual([['Un produit à finir dans 3 jours', 'Riz', 'frigo']]);
    await set('alert_hour = null'); expect(await run('2026-05-11T01:00:00Z')).toEqual([]);
    await set(`alert_hour = 18, alert_days = 1, time_zone = 'Mars/Base'`); expect(await run('2026-05-10T16:00:00Z')).toHaveLength(1);
    await expect(set('alert_hour = 24')).rejects.toThrow(/check constraint/);
    await expect(as(A, 'select notify_expiring()')).rejects.toThrow(/permission denied/);
  });
});
