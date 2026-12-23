-- Fil du foyer, dépenses récurrentes et notifications.
create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ─── Messages ───────────────────────────────────────────────
alter table public.expenses add constraint expenses_household_id_id_key unique (household_id, id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  author uuid not null,
  body text not null check (length(trim(body)) between 1 and 1000),
  expense_id uuid, -- réponse à une dépense
  created_at timestamptz not null default now(),
  foreign key (household_id, author) references public.members (household_id, id) on delete cascade,
  foreign key (household_id, expense_id) references public.expenses (household_id, id) on delete set null (expense_id)
);
create index on public.messages (household_id, created_at desc);
create index on public.messages (household_id, expense_id);

alter table public.messages enable row level security;
revoke all on public.messages from anon, authenticated;
grant select, insert, update, delete on public.messages to authenticated;
create policy "lecture" on public.messages for select to authenticated
  using (public.is_household_user(household_id));
-- On n'écrit, ne modifie et ne supprime qu'en son propre nom.
create policy "ses messages" on public.messages for all to authenticated
  using (public.is_household_user(household_id)
    and exists (select 1 from public.members m where m.id = author and m.user_id = (select auth.uid())))
  with check (public.is_household_user(household_id)
    and exists (select 1 from public.members m where m.id = author and m.user_id = (select auth.uid())));

-- ─── Dépenses récurrentes ───────────────────────────────────
create table public.recurring (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  description text not null default '',
  category text not null default 'Autres',
  amount numeric(12,2) not null check (amount > 0),
  kind text not null check (kind in ('common', 'personal')),
  paid_by uuid,
  for_member uuid,
  day int not null check (day between 1 and 31), -- le dernier jour du mois s'il est plus court
  next_month date not null check (next_month = date_trunc('month', next_month)),
  created_at timestamptz not null default now(),
  check ((kind = 'common' and for_member is null) or (kind = 'personal' and for_member is not null)),
  foreign key (household_id, paid_by) references public.members (household_id, id),
  foreign key (household_id, for_member) references public.members (household_id, id)
);
create index on public.recurring (household_id);
alter table public.recurring enable row level security;
revoke all on public.recurring from anon, authenticated;
grant select, insert, update, delete on public.recurring to authenticated;
create policy "foyer" on public.recurring for all to authenticated
  using (public.is_household_user(household_id)) with check (public.is_household_user(household_id));

-- Crée les dépenses arrivées à échéance. Un mois clôturé est passé sans rien ajouter.
create function public.run_recurring(p_today date default current_date) returns int
language plpgsql security definer set search_path = '' as $$
declare r public.recurring; due date; n int := 0;
begin
  for r in select * from public.recurring where next_month <= p_today for update skip locked loop
    loop
      due := least(r.next_month + (r.day - 1), (r.next_month + interval '1 month' - interval '1 day')::date);
      exit when due > p_today;
      if not exists (select 1 from public.closings c where c.household_id = r.household_id and c.month = r.next_month)
         and not exists (select 1 from public.members m where m.id in (r.paid_by, r.for_member) and m.left_month <= r.next_month) then
        insert into public.expenses (household_id, date, category, description, amount, kind, paid_by, for_member)
          values (r.household_id, due, r.category, r.description, r.amount, r.kind, r.paid_by, r.for_member);
        n := n + 1;
      end if;
      r.next_month := (r.next_month + interval '1 month')::date;
    end loop;
    update public.recurring set next_month = r.next_month where id = r.id;
  end loop;
  return n;
end $$;

-- ─── Notifications ──────────────────────────────────────────
create table public.push_subscriptions (
  -- Seuls les services de notification des navigateurs sont acceptés.
  endpoint text primary key check (length(endpoint) < 1000 and endpoint ~
    '^https://(fcm\.googleapis\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/'),
  household_id uuid not null references public.households on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now()
);
create index on public.push_subscriptions (household_id);
create index on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;
grant select, delete on public.push_subscriptions to service_role;
create policy "lecture" on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
create policy "suppression" on public.push_subscriptions for delete to authenticated using (user_id = (select auth.uid()));

-- Réglages serveur : aucun accès depuis l'application.
create table public.push_config (
  id boolean primary key default true check (id),
  function_url text not null,
  hook_secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  public_key text,
  private_jwk jsonb
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
grant select, update on public.push_config to service_role;
insert into public.push_config (function_url) values ('https://amroqqqyadrljxozrnjk.supabase.co/functions/v1/notifier');

create function public.push_public_key() returns text
language sql stable security definer set search_path = '' as $$ select public_key from public.push_config $$;

-- Un téléphone partagé passe au dernier compte connecté : d'où cette fonction plutôt qu'un accès direct.
create function public.subscribe_push(p_household uuid, p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_household_user(p_household) then raise exception 'Accès refusé' using errcode = '42501'; end if;
  insert into public.push_subscriptions (endpoint, household_id, user_id, p256dh, auth)
    values (p_endpoint, p_household, auth.uid(), p_p256dh, p_auth)
    on conflict (endpoint) do update set household_id = excluded.household_id, user_id = excluded.user_id,
      p256dh = excluded.p256dh, auth = excluded.auth;
end $$;

-- Envoi en arrière-plan : un échec ne bloque jamais l'enregistrement.
create function public.send_push(p_payload jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.push_config;
begin
  select * into c from public.push_config;
  if c.public_key is null then return; end if;
  perform net.http_post(url := c.function_url, body := p_payload,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', c.hook_secret));
exception when others then raise warning 'Notification non envoyée : %', sqlerrm;
end $$;

create function public.test_push(p_household uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_household_user(p_household) then raise exception 'Accès refusé' using errcode = '42501'; end if;
  perform public.send_push(jsonb_build_object('household', p_household, 'only', auth.uid(),
    'title', 'Home Hub', 'body', 'Les notifications fonctionnent sur ce téléphone.', 'tag', 'essai'));
end $$;

create function public.notify_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.send_push(jsonb_build_object('household', new.household_id, 'except', auth.uid(), 'tag', new.id,
    'title', (select name from public.members where id = new.author), 'body', left(new.body, 300)));
  return null;
end $$;
create trigger notify_message after insert on public.messages for each row execute function public.notify_message();

-- Une seule dépense à la fois : un import ou l'ajout automatique ne prévient personne.
create function public.notify_expense() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.expenses; who text;
begin
  if auth.uid() is null or (select count(*) from added) <> 1 then return null; end if;
  select * into e from added;
  select name into who from public.members where household_id = e.household_id and user_id = auth.uid();
  perform public.send_push(jsonb_build_object('household', e.household_id, 'except', auth.uid(), 'tag', e.id,
    'title', coalesce(who, 'Home Hub') || ' a ajouté ' || coalesce(nullif(e.description, ''), e.category),
    'body', replace(trim(to_char(e.amount, '999999990.00')), '.', ',') || ' €, '
      || case when e.kind = 'common' then 'dépense commune' else 'pour ' || (select name from public.members where id = e.for_member) end));
  return null;
end $$;
create trigger notify_expense after insert on public.expenses
  referencing new table as added for each statement execute function public.notify_expense();

revoke execute on function public.run_recurring(date), public.push_public_key(), public.send_push(jsonb), public.test_push(uuid),
  public.subscribe_push(uuid, text, text, text), public.notify_message(), public.notify_expense() from public, anon, authenticated;
grant execute on function public.push_public_key(), public.test_push(uuid), public.subscribe_push(uuid, text, text, text) to authenticated;

alter publication supabase_realtime add table public.messages, public.recurring;

-- Chaque matin : 5 h en Martinique, 10 h ou 11 h en métropole.
select cron.schedule('depenses-recurrentes', '0 9 * * *', 'select public.run_recurring()');
