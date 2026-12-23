-- Compte commun en option, et ajout d'une dépense depuis le widget.
alter table public.households add column joint_account boolean not null default false;
grant update (joint_account) on public.households to authenticated;

-- Le jeton du widget permet désormais deux choses : lire de quoi remplir le formulaire, et ajouter une dépense.
create function public.widget_owner(p_token text, out household uuid, out member uuid, out account uuid, out day date)
language plpgsql stable security definer set search_path = '' as $$
begin
  select t.household_id, mb.id, t.user_id, (now() at time zone t.time_zone)::date into household, member, account, day
    from public.widget_tokens t
    join public.household_users hu on hu.household_id = t.household_id and hu.user_id = t.user_id
    left join public.members mb on mb.household_id = t.household_id and mb.user_id = t.user_id
    where t.token_hash = sha256(convert_to(p_token, 'UTF8'));
  if household is null then raise exception 'Jeton invalide' using errcode = '42501'; end if;
  if member is null then raise exception 'Reliez d''abord votre compte à un membre du foyer dans Home Hub' using errcode = 'P0001'; end if;
end $$;

create function public.widget_form(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare o record;
begin
  select * into o from public.widget_owner(p_token);
  return jsonb_build_object('me', o.member,
    'people', (select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by id <> o.member, created_at, id)
      from public.members where household_id = o.household and (left_month is null or left_month > o.day)),
    -- Libellés les plus fréquents des trois derniers mois.
    'labels', (select coalesce(jsonb_agg(s order by n desc, s), '[]') from (
      select (array_agg(trim(description) order by created_at desc))[1] s, count(*) n from public.expenses
        where household_id = o.household and date > o.day - 92 and length(trim(description)) between 1 and 18
        group by lower(trim(description)) order by n desc, 1 limit 4) x));
end $$;

-- p_id vient du téléphone : renvoyer la même dépense après une coupure ne la crée pas deux fois.
create function public.widget_add_expense(p_token text, p_id uuid, p_amount numeric, p_description text, p_for uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare o record; label text := left(trim(coalesce(p_description, '')), 120); cat text;
begin
  select * into o from public.widget_owner(p_token);
  if p_amount is null or p_amount <= 0 or p_amount >= 1000000 then raise exception 'Montant invalide' using errcode = 'P0001'; end if;
  -- Même catégorie que les achats au même nom, sinon que ceux qui partagent un mot.
  select category into cat from public.expenses e, lateral (select
      case when lower(trim(e.description)) = lower(label) then 2
           when regexp_split_to_array(lower(e.description), '[^[:alnum:]]+')
             && array(select w from regexp_split_to_table(lower(label), '[^[:alnum:]]+') w where length(w) > 2) then 1 else 0 end k) s
    where e.household_id = o.household and label <> '' and k > 0
    group by category order by max(k) desc, count(*) desc, max(e.date) desc limit 1;
  perform set_config('homehub.actor', o.account::text, true);
  insert into public.expenses (id, household_id, date, category, description, amount, kind, paid_by, for_member)
    values (p_id, o.household, o.day, coalesce(cat, 'Autres'), upper(left(label, 1)) || substr(label, 2), round(p_amount, 2),
      case when p_for is null then 'common' else 'personal' end, o.member, p_for)
    on conflict (id) do nothing;
end $$;

-- La notification reconnaît aussi une dépense venue du widget.
create or replace function public.notify_expense() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.expenses; who text; actor uuid := coalesce(auth.uid(), nullif(current_setting('homehub.actor', true), '')::uuid);
begin
  if actor is null or (select count(*) from added) <> 1 then return null; end if;
  select * into e from added;
  select name into who from public.members where household_id = e.household_id and user_id = actor;
  perform public.send_push(jsonb_build_object('household', e.household_id, 'except', actor, 'tag', e.id,
    'title', coalesce(who, 'Home Hub') || ' a ajouté ' || coalesce(nullif(e.description, ''), e.category),
    'body', replace(trim(to_char(e.amount, '999999990.00')), '.', ',') || ' €, '
      || case when e.kind = 'common' then 'dépense commune' else 'pour ' || (select name from public.members where id = e.for_member) end));
  return null;
end $$;

revoke execute on function public.widget_owner(text), public.widget_form(text),
  public.widget_add_expense(text, uuid, numeric, text, uuid) from public, anon, authenticated;
grant execute on function public.widget_form(text), public.widget_add_expense(text, uuid, numeric, text, uuid) to anon, authenticated;
