-- Réveille le widget dès que le fil change, sans attendre sa mise à jour régulière.
create table public.widget_push (
  endpoint text primary key check (length(endpoint) < 1000 and endpoint ~ '^https://fcm\.googleapis\.com/fcm/send/[A-Za-z0-9_:%-]+$'),
  household_id uuid not null references public.households on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now()
);
create index on public.widget_push (household_id);
create index on public.widget_push (user_id);
alter table public.widget_push enable row level security; -- aucun accès direct
revoke all on public.widget_push from anon, authenticated;
grant select, delete on public.widget_push to service_role;

create function public.widget_subscribe(p_token text, p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
declare o record;
begin
  select * into o from public.widget_owner(p_token);
  insert into public.widget_push (endpoint, household_id, user_id) values (p_endpoint, o.household, o.account)
    on conflict (endpoint) do update set household_id = excluded.household_id, user_id = excluded.user_id, created_at = now();
  -- Quelques appareils par personne suffisent : les plus anciennes adresses sont oubliées.
  delete from public.widget_push where user_id = o.account and endpoint not in
    (select endpoint from public.widget_push where user_id = o.account order by created_at desc, endpoint = p_endpoint desc limit 5);
end $$;

create or replace function public.widget_form(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare o record;
begin
  select * into o from public.widget_owner(p_token);
  return jsonb_build_object('me', o.member, 'push_key', public.push_public_key(),
    'people', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'color', color) order by id <> o.member, created_at, id)
      from public.members where household_id = o.household and (left_month is null or left_month > o.day)),
    -- Libellés les plus fréquents des trois derniers mois.
    'labels', (select coalesce(jsonb_agg(s order by n desc, s), '[]') from (
      select (array_agg(trim(description) order by created_at desc))[1] s, count(*) n from public.expenses
        where household_id = o.household and date > o.day - 92 and length(trim(description)) between 1 and 18
        group by lower(trim(description)) order by n desc, 1 limit 4) x),
    -- Messages et dépenses mêlés, du plus ancien au plus récent.
    'feed', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'at', floor(extract(epoch from f.at) * 1000), 'by', f.by,
        'name', m.name, 'color', m.color, 'text', f.text, 'amount', f.amount) order by f.at, f.id), '[]') from (
      (select id, created_at at, author by, body text, null::numeric amount from public.messages
        where household_id = o.household order by created_at desc limit 30)
      union all
      (select id, created_at, paid_by, coalesce(nullif(description, ''), category), amount from public.expenses
        where household_id = o.household order by created_at desc limit 30)
      order by 2 desc, 1 limit 30) f left join public.members m on m.id = f.by));
end $$;

-- Modification, suppression, import ou ajout automatique : le widget se met à jour, sans notification.
create function public.wake_widgets() returns trigger
language plpgsql security definer set search_path = '' as $$
declare h uuid;
begin
  for h in select distinct household_id from changed loop
    if exists (select 1 from public.widget_push where household_id = h) then
      perform public.send_push(jsonb_build_object('household', h, 'silent', true));
    end if;
  end loop;
  return null;
end $$;
create trigger wake_on_update after update on public.messages referencing new table as changed for each statement execute function public.wake_widgets();
create trigger wake_on_delete after delete on public.messages referencing old table as changed for each statement execute function public.wake_widgets();
create trigger wake_on_update after update on public.expenses referencing new table as changed for each statement execute function public.wake_widgets();
create trigger wake_on_delete after delete on public.expenses referencing old table as changed for each statement execute function public.wake_widgets();

create or replace function public.notify_expense() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.expenses; who text; h uuid; actor uuid := coalesce(auth.uid(), nullif(current_setting('homehub.actor', true), '')::uuid);
begin
  if actor is null or (select count(*) from added) <> 1 then
    for h in select distinct household_id from added loop
      if exists (select 1 from public.widget_push where household_id = h) then
        perform public.send_push(jsonb_build_object('household', h, 'silent', true));
      end if;
    end loop;
    return null;
  end if;
  select * into e from added;
  select name into who from public.members where household_id = e.household_id and user_id = actor;
  perform public.send_push(jsonb_build_object('household', e.household_id, 'except', actor, 'tag', e.id,
    'title', coalesce(who, 'Home Hub') || ' a ajouté ' || coalesce(nullif(e.description, ''), e.category),
    'body', replace(trim(to_char(e.amount, '999999990.00')), '.', ',') || ' €, '
      || case when e.kind = 'common' then 'dépense commune' else 'pour ' || (select name from public.members where id = e.for_member) end));
  return null;
end $$;

revoke execute on function public.widget_subscribe(text, text), public.wake_widgets() from public, anon, authenticated;
grant execute on function public.widget_subscribe(text, text) to anon, authenticated;
