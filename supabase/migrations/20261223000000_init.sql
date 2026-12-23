-- Home Hub : schéma, sécurité (RLS) et fonctions.
-- Principe : chaque ligne appartient à un foyer, et seules les personnes
-- rattachées à ce foyer peuvent la lire ou la modifier.

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  invite_code text not null unique
    default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
  categories text[] not null default
    '{Alimentation,Transport,Logement,Santé,Loisirs,Vêtements,Éducation,Épargne,Autres}',
  aisles text[] not null default '{Frais,Épicerie,Boissons,Hygiène,Entretien,Surgelés,Autres}',
  stores text[] not null default '{Carrefour,Leclerc,Pharmacie}',
  created_at timestamptz not null default now()
);

create table public.household_users (
  household_id uuid not null references public.households on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index on public.household_users (user_id);

create table public.members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  user_id uuid references auth.users on delete set null,
  name text not null check (length(trim(name)) between 1 and 60),
  color text not null default '#2a78d6' check (color ~ '^#[0-9a-fA-F]{6}$'),
  -- premier mois où la personne ne participe plus (null = toujours présente)
  left_month date check (left_month = date_trunc('month', left_month)),
  created_at timestamptz not null default now(),
  unique (household_id, id),
  unique (household_id, user_id)
);

-- Un revenu vaut pour son mois et les suivants, jusqu'au prochain revenu saisi.
create table public.incomes (
  household_id uuid not null,
  member_id uuid not null,
  month date not null check (month = date_trunc('month', month)),
  amount numeric(12,2) not null check (amount >= 0),
  primary key (member_id, month),
  foreign key (household_id, member_id) references public.members (household_id, id) on delete cascade
);
create index on public.incomes (household_id);

-- Montant total à verser chaque mois sur le compte commun (même règle de report).
create table public.budgets (
  household_id uuid not null references public.households on delete cascade,
  month date not null check (month = date_trunc('month', month)),
  amount numeric(12,2) not null check (amount >= 0),
  primary key (household_id, month)
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  date date not null,
  category text not null default 'Autres',
  description text not null default '',
  amount numeric(12,2) not null check (amount > 0),
  kind text not null check (kind in ('common', 'personal')),
  paid_by uuid,     -- null = payé par le compte commun
  for_member uuid,  -- obligatoire pour une dépense individuelle
  created_at timestamptz not null default now(),
  check ((kind = 'common' and for_member is null) or (kind = 'personal' and for_member is not null)),
  foreign key (household_id, paid_by) references public.members (household_id, id),
  foreign key (household_id, for_member) references public.members (household_id, id)
);
create index on public.expenses (household_id, date desc);

create table public.deposits (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  member_id uuid not null,
  month date not null check (month = date_trunc('month', month)),
  date date not null,
  amount numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  foreign key (household_id, member_id) references public.members (household_id, id)
);
create index on public.deposits (household_id, month);

-- month = le mois soldé, qui peut être antérieur à la date du paiement.
create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  from_member uuid not null,
  to_member uuid not null,
  month date not null check (month = date_trunc('month', month)),
  date date not null,
  amount numeric(12,2) not null check (amount > 0),
  note text not null default '',
  created_at timestamptz not null default now(),
  check (from_member <> to_member),
  foreign key (household_id, from_member) references public.members (household_id, id),
  foreign key (household_id, to_member) references public.members (household_id, id)
);
create index on public.settlements (household_id, month);

create table public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  aisle text not null default 'Autres',
  store text not null default 'Tous',
  checked boolean not null default false,
  archived boolean not null default false, -- acheté : sert aux suggestions
  created_at timestamptz not null default now()
);
create index on public.shopping_items (household_id, archived);

create table public.loyalty_cards (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  store text not null check (length(trim(store)) between 1 and 60),
  number text not null check (length(number) between 1 and 200),
  format text not null check (format in ('EAN13', 'EAN8', 'CODE128', 'QR')),
  color text not null default '#1f4e79' check (color ~ '^#[0-9a-fA-F]{6}$'),
  holder uuid,
  created_at timestamptz not null default now(),
  foreign key (household_id, holder) references public.members (household_id, id)
);
create index on public.loyalty_cards (household_id);

create table public.closings (
  household_id uuid not null references public.households on delete cascade,
  month date not null check (month = date_trunc('month', month)),
  closed_at timestamptz not null default now(),
  primary key (household_id, month)
);

-- Jeton de lecture seule pour le widget. Seule son empreinte est conservée.
create table public.widget_tokens (
  user_id uuid not null references auth.users on delete cascade,
  household_id uuid not null references public.households on delete cascade,
  token_hash bytea not null unique,
  time_zone text not null default 'Europe/Paris', -- pour changer de mois à l'heure locale
  created_at timestamptz not null default now(),
  primary key (user_id, household_id)
);

-- ─── Sécurité ───────────────────────────────────────────────
create function public.is_household_user(hh uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.household_users
    where household_id = hh and user_id = (select auth.uid())
  );
$$;

alter table public.households enable row level security;
alter table public.household_users enable row level security;
alter table public.widget_tokens enable row level security; -- aucun accès direct

create policy "lecture" on public.households for select to authenticated
  using (public.is_household_user(id));
create policy "modification" on public.households for update to authenticated
  using (public.is_household_user(id)) with check (public.is_household_user(id));
create policy "lecture" on public.household_users for select to authenticated
  using (user_id = (select auth.uid()));

do $$
declare t text;
begin
  foreach t in array array['members','incomes','budgets','expenses','deposits',
    'settlements','shopping_items','loyalty_cards','closings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "foyer" on public.%I for all to authenticated
      using (public.is_household_user(household_id))
      with check (public.is_household_user(household_id))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
revoke all on public.households, public.household_users, public.widget_tokens from anon, authenticated;
grant select on public.households, public.household_users to authenticated;
grant update (name, categories, aisles, stores) on public.households to authenticated;

-- Un compte ne peut être relié à un membre que par son propriétaire.
create function public.guard_member_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null
     and new.user_id is distinct from (case when tg_op = 'UPDATE' then old.user_id end)
     and (new.user_id is distinct from auth.uid()
          or (tg_op = 'UPDATE' and old.user_id is not null)) then
    raise exception 'Ce profil est relié à un autre compte' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_member_user before insert or update on public.members
  for each row execute function public.guard_member_user();

-- Un mois clôturé ne bouge plus (remboursements et virements restent possibles).
create function public.guard_closed_month() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb; m date;
begin
  for r in select x from (values (case when tg_op <> 'INSERT' then to_jsonb(old) end),
                                 (case when tg_op <> 'DELETE' then to_jsonb(new) end)) v(x)
           where x is not null loop
    m := date_trunc('month', coalesce(r->>'month', r->>'date')::date)::date;
    if exists (select 1 from public.closings c
               where c.household_id = (r->>'household_id')::uuid and c.month = m)
       and exists (select 1 from public.households h where h.id = (r->>'household_id')::uuid) then
      raise exception 'Le mois % est clôturé', to_char(m, 'MM/YYYY') using errcode = 'P0001';
    end if;
  end loop;
  return coalesce(new, old);
end $$;
create trigger guard_closed_month before insert or update or delete on public.expenses
  for each row execute function public.guard_closed_month();
create trigger guard_closed_month before insert or update or delete on public.incomes
  for each row execute function public.guard_closed_month();
create trigger guard_closed_month before insert or update or delete on public.budgets
  for each row execute function public.guard_closed_month();

-- ─── Foyer : création et invitation ─────────────────────────
create function public.create_household(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare hh uuid;
begin
  if auth.uid() is null then raise exception 'Connexion requise' using errcode = '42501'; end if;
  insert into public.households (name) values (trim(p_name)) returning id into hh;
  insert into public.household_users (household_id, user_id) values (hh, auth.uid());
  return hh;
end $$;

create function public.join_household(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare hh uuid;
begin
  if auth.uid() is null then raise exception 'Connexion requise' using errcode = '42501'; end if;
  select id into hh from public.households
    where invite_code = upper(regexp_replace(p_code, '[^0-9A-Za-z]', '', 'g'));
  if hh is null then raise exception 'Code d''invitation inconnu' using errcode = 'P0001'; end if;
  insert into public.household_users (household_id, user_id) values (hh, auth.uid())
    on conflict do nothing;
  return hh;
end $$;

create function public.renew_invite_code(p_household uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare code text;
begin
  if not public.is_household_user(p_household) then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  update public.households
    set invite_code = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
    where id = p_household returning invite_code into code;
  return code;
end $$;

-- ─── Widget ─────────────────────────────────────────────────
create function public.create_widget_token(p_household uuid, p_time_zone text default 'Europe/Paris') returns text
language plpgsql security definer set search_path = '' as $$
declare tok text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not public.is_household_user(p_household) then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  perform now() at time zone p_time_zone; -- refuse un fuseau inconnu
  insert into public.widget_tokens (user_id, household_id, token_hash, time_zone)
    values (auth.uid(), p_household, sha256(convert_to(tok, 'UTF8')), p_time_zone)
    on conflict (user_id, household_id)
    do update set token_hash = excluded.token_hash, time_zone = excluded.time_zone, created_at = now();
  return tok;
end $$;

-- Répartit un montant (en centimes) au prorata des revenus du mois, au centime
-- près. Même règle que split() dans src/lib/calc.ts : les tests comparent les deux.
create function public.split_by_income(hh uuid, m date, cents bigint)
returns table (member_id uuid, share bigint)
language sql stable set search_path = '' as $$
  with w as (
    select mb.id, coalesce(
      (select (i.amount * 100)::numeric from public.incomes i
        where i.member_id = mb.id and i.month <= m order by i.month desc limit 1),
      (select (i.amount * 100)::numeric from public.incomes i
        where i.member_id = mb.id order by i.month limit 1), 0) as raw
    from public.members mb
    where mb.household_id = hh and (mb.left_month is null or mb.left_month > m)
  ), w2 as (
    select id, case when sum(raw) over () = 0 then 1 else raw end as wt from w
  ), s as (
    select id, wt, sum(wt) over () as tot from w2
  ), f as (
    select id, div(cents * wt, tot) as base, mod(cents * wt, tot) as rest from s
  )
  select id, (base + case when row_number() over (order by rest desc, id)
                               <= cents - sum(base) over () then 1 else 0 end)::bigint
  from f;
$$;

create function public.widget_summary(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  hh uuid; me uuid;
  m date;
  target numeric; common_all numeric; common_members numeric;
  balance bigint; due bigint; todo int; next_items jsonb;
begin
  select t.household_id, mb.id, date_trunc('month', now() at time zone t.time_zone)::date into hh, me, m
    from public.widget_tokens t
    -- un jeton cesse de fonctionner si la personne quitte le foyer
    join public.household_users hu on hu.household_id = t.household_id and hu.user_id = t.user_id
    left join public.members mb on mb.household_id = t.household_id and mb.user_id = t.user_id
    where t.token_hash = sha256(convert_to(p_token, 'UTF8'));
  if hh is null then raise exception 'Jeton invalide' using errcode = '42501'; end if;

  select coalesce(sum(amount), 0), coalesce(sum(amount) filter (where paid_by is not null), 0)
    into common_all, common_members
    from public.expenses
    where household_id = hh and kind = 'common' and date >= m and date < m + interval '1 month';

  target := coalesce(
    (select amount from public.budgets where household_id = hh and month <= m order by month desc limit 1),
    (select amount from public.budgets where household_id = hh order by month limit 1), 0);

  if me is not null then
    select
      coalesce(sum(case when e.paid_by = me and (e.kind = 'common' or e.for_member <> me) then e.amount else 0 end), 0) * 100
      - coalesce(sum(case when e.kind = 'personal' and e.for_member = me and e.paid_by <> me then e.amount else 0 end), 0) * 100
      into balance
      from public.expenses e
      where e.household_id = hh and e.date >= m and e.date < m + interval '1 month';
    balance := balance
      - coalesce((select share from public.split_by_income(hh, m, (common_members * 100)::bigint) where member_id = me), 0)
      + coalesce((select sum(case when from_member = me then amount else -amount end) * 100
                  from public.settlements
                  where household_id = hh and month = m and me in (from_member, to_member)), 0);
    due := coalesce((select share from public.split_by_income(hh, m, (target * 100)::bigint) where member_id = me), 0)
      + coalesce((select sum(amount) * 100 from public.expenses
                  where household_id = hh and kind = 'personal' and paid_by is null and for_member = me
                    and date >= m and date < m + interval '1 month'), 0)
      - coalesce((select sum(amount) * 100 from public.deposits
                  where household_id = hh and member_id = me and month = m), 0);
  end if;

  select count(*) into todo from public.shopping_items
    where household_id = hh and not archived and not checked;
  select coalesce(jsonb_agg(name), '[]') into next_items from (
    select name from public.shopping_items
      where household_id = hh and not archived and not checked order by created_at limit 5) x;

  return jsonb_build_object('month', to_char(m, 'YYYY-MM'), 'common', common_all,
    'balance', round(balance / 100.0, 2), 'due', round(due / 100.0, 2), 'todo', todo, 'items', next_items);
end $$;

-- Supabase accorde l'exécution à tous par défaut : on ne laisse que le nécessaire.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.is_household_user(uuid), public.create_household(text),
  public.join_household(text), public.renew_invite_code(uuid), public.create_widget_token(uuid, text)
  to authenticated;
grant execute on function public.widget_summary(text) to anon, authenticated;

-- ─── Mises à jour en direct entre les téléphones ────────────
alter publication supabase_realtime add table public.households, public.members, public.incomes,
  public.budgets, public.expenses, public.deposits, public.settlements,
  public.shopping_items, public.loyalty_cards, public.closings;
