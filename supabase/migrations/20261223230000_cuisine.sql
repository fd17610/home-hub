-- Recettes, planning des repas et frigo.
create function public.valid_ingredients(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) <> 'array' then false else jsonb_array_length(p) <= 100 and not exists (
    select 1 from jsonb_array_elements(p) i
    where jsonb_typeof(i) <> 'object'
      or jsonb_typeof(i->'name') is distinct from 'string' or length(trim(i->>'name')) not between 1 and 120
      or jsonb_typeof(i->'unit') is distinct from 'string' or length(i->>'unit') > 30
      or coalesce(jsonb_typeof(i->'qty'), '') not in ('number', 'null')) end;
$$;

create table public.recipes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  servings int not null default 2 check (servings between 1 and 50),
  -- [{name, qty (null = au goût), unit}]
  ingredients jsonb not null default '[]' check (public.valid_ingredients(ingredients)),
  steps text not null default '' check (length(steps) <= 10000),
  created_at timestamptz not null default now(),
  unique (household_id, id)
);

create table public.meals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  date date not null,
  slot text not null check (slot in ('midi', 'soir')),
  recipe_id uuid, -- null = repas libre (restes, restaurant…)
  title text not null check (length(trim(title)) between 1 and 120),
  servings int not null default 2 check (servings between 1 and 50),
  listed int not null default 0 check (listed >= 0), -- nombre de parts déjà passées dans la liste de courses
  done boolean not null default false,   -- cuisiné : ingrédients retirés du frigo
  created_at timestamptz not null default now(),
  foreign key (household_id, recipe_id) references public.recipes (household_id, id) on delete set null (recipe_id)
);
create index on public.meals (household_id, date);
create index on public.meals (household_id, recipe_id);

create table public.stock_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  qty numeric(10,3) check (qty >= 0), -- null = quantité non suivie
  unit text not null default '' check (length(unit) <= 30),
  place text not null default 'frigo' check (place in ('frigo', 'congelateur', 'placard')),
  expires date,
  created_at timestamptz not null default now()
);
create index on public.stock_items (household_id);
create index on public.stock_items (expires);

alter table public.shopping_items
  add column qty numeric(10,3) check (qty >= 0),
  add column unit text not null default '' check (length(unit) <= 30);

do $$
declare t text;
begin
  foreach t in array array['recipes', 'meals', 'stock_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "foyer" on public.%I for all to authenticated
      using (public.is_household_user(household_id)) with check (public.is_household_user(household_id))', t);
  end loop;
end $$;

-- Chaque matin, une seule notification par foyer pour ce qui se périme aujourd'hui ou demain.
create function public.notify_expiring(p_today date default current_date) returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select household_id, count(*) as nb, string_agg(name, ', ' order by expires, name) as names
             from public.stock_items
             where expires between p_today and p_today + 1 and place <> 'congelateur' group by household_id loop
    perform public.send_push(jsonb_build_object('household', r.household_id, 'tag', 'frigo',
      'title', case when r.nb = 1 then 'Un produit à finir vite' else r.nb || ' produits à finir vite' end,
      'body', left(r.names, 300)));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.notify_expiring(date), public.valid_ingredients(jsonb) from public, anon, authenticated;
grant execute on function public.valid_ingredients(jsonb) to authenticated; -- appelée par le contrôle de la table

alter publication supabase_realtime add table public.recipes, public.meals, public.stock_items;

-- 8 h en Martinique, 13 h ou 14 h en métropole.
select cron.schedule('produits-a-finir', '0 12 * * *', 'select public.notify_expiring()');
